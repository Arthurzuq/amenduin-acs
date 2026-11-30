-- ACS tournament bracket v2
-- Single transactional source of truth in normalized tournament tables.
-- The former JSON board table is intentionally retired.

CREATE OR REPLACE FUNCTION public.acs_admin_save_bracket_v2(p_tournament_id uuid, p_groups jsonb, p_matches jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_tournament public.tournaments%rowtype;
  v_stage public.tournament_stages%rowtype;
  v_group jsonb;
  v_match jsonb;
  v_existing public.tournament_bracket_nodes%rowtype;
  v_source public.tournament_bracket_nodes%rowtype;
  v_target public.tournament_bracket_nodes%rowtype;
  v_group_id uuid;
  v_team_id uuid;
  v_stage_id uuid;
  v_team_a uuid;
  v_team_b uuid;
  v_winner_target uuid;
  v_winner_slot text;
  v_loser_target uuid;
  v_loser_slot text;
  v_schedule jsonb;
  v_editor text;
  v_group_count integer := 0;
  v_match_count integer := 0;
  v_created_stage boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT public.acs_is_admin() THEN
    RAISE EXCEPTION 'Somente administradores podem salvar a estrutura do campeonato.';
  END IF;
  IF p_tournament_id IS NULL THEN
    RAISE EXCEPTION 'Campeonato não informado.';
  END IF;
  IF jsonb_typeof(p_groups) <> 'array' OR jsonb_typeof(p_matches) <> 'array' THEN
    RAISE EXCEPTION 'Grupos e partidas precisam ser enviados como listas.';
  END IF;

  SELECT * INTO v_tournament
  FROM public.tournaments
  WHERE id = p_tournament_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Campeonato não encontrado.';
  END IF;

  DROP TABLE IF EXISTS pg_temp.acs_bracket_v2_groups;
  DROP TABLE IF EXISTS pg_temp.acs_bracket_v2_matches;
  DROP TABLE IF EXISTS pg_temp.acs_bracket_v2_edges;
  DROP TABLE IF EXISTS pg_temp.acs_bracket_v2_schedules;

  CREATE TEMP TABLE acs_bracket_v2_groups (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    sort_order integer NOT NULL,
    team_ids uuid[] NOT NULL,
    UNIQUE (name),
    UNIQUE (sort_order)
  ) ON COMMIT DROP;

  CREATE TEMP TABLE acs_bracket_v2_matches (
    id uuid PRIMARY KEY,
    bracket_side text NOT NULL,
    group_id uuid,
    round_number integer NOT NULL,
    match_number integer NOT NULL,
    team_a_id uuid,
    team_b_id uuid,
    source_a_id uuid,
    source_a_result text,
    source_b_id uuid,
    source_b_result text,
    config jsonb NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (bracket_side, round_number, match_number),
    CHECK (round_number > 0),
    CHECK (match_number > 0),
    CHECK (team_a_id IS NULL OR team_b_id IS NULL OR team_a_id <> team_b_id)
  ) ON COMMIT DROP;

  INSERT INTO pg_temp.acs_bracket_v2_groups(id, name, sort_order, team_ids)
  SELECT
    x.id,
    nullif(btrim(x.name), ''),
    x.sort_order,
    ARRAY(
      SELECT value::uuid
      FROM jsonb_array_elements_text(coalesce(x.team_ids, '[]'::jsonb)) value
    )
  FROM jsonb_to_recordset(p_groups) AS x(
    id uuid, name text, sort_order integer, team_ids jsonb
  );

  INSERT INTO pg_temp.acs_bracket_v2_matches(
    id, bracket_side, group_id, round_number, match_number,
    team_a_id, team_b_id, source_a_id, source_a_result,
    source_b_id, source_b_result, config
  )
  SELECT
    x.id, x.bracket_side, x.group_id, x.round_number, x.match_number,
    x.team_a_id, x.team_b_id, x.source_a_id, x.source_a_result,
    x.source_b_id, x.source_b_result, coalesce(x.config, '{}'::jsonb)
  FROM jsonb_to_recordset(p_matches) AS x(
    id uuid, bracket_side text, group_id uuid,
    round_number integer, match_number integer,
    team_a_id uuid, team_b_id uuid,
    source_a_id uuid, source_a_result text,
    source_b_id uuid, source_b_result text,
    config jsonb
  );

  v_group_count := (SELECT count(*) FROM pg_temp.acs_bracket_v2_groups);
  v_match_count := (SELECT count(*) FROM pg_temp.acs_bracket_v2_matches);

  IF EXISTS (
    SELECT 1 FROM pg_temp.acs_bracket_v2_groups
    WHERE name IS NULL OR sort_order < 1
  ) THEN
    RAISE EXCEPTION 'Cada grupo precisa de nome e ordem válidos.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_temp.acs_bracket_v2_groups
    WHERE cardinality(team_ids) < 2
  ) THEN
    RAISE EXCEPTION 'Cada grupo precisa ter pelo menos duas equipes.';
  END IF;
  IF EXISTS (
    SELECT members.team_id
    FROM pg_temp.acs_bracket_v2_groups g
    CROSS JOIN LATERAL unnest(g.team_ids) AS members(team_id)
    GROUP BY members.team_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Uma equipe não pode pertencer a mais de um grupo.';
  END IF;
  IF EXISTS (
    SELECT members.team_id
    FROM pg_temp.acs_bracket_v2_groups g
    CROSS JOIN LATERAL unnest(g.team_ids) AS members(team_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tournament_registrations r
      WHERE r.tournament_id = p_tournament_id
        AND r.team_id = members.team_id
        AND r.status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'Todos os participantes dos grupos precisam ter inscrição aprovada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_temp.acs_bracket_v2_matches m
    WHERE m.bracket_side NOT IN ('groups','upper','lower','grand_final')
       OR (m.bracket_side = 'groups' AND m.group_id IS NULL)
       OR (m.bracket_side <> 'groups' AND m.group_id IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'Uma partida possui uma fase ou um grupo inválido.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_temp.acs_bracket_v2_matches m
    WHERE (m.source_a_id IS NOT NULL AND
             (m.source_a_result IS NULL OR m.source_a_result NOT IN ('winner','loser') OR m.team_a_id IS NOT NULL))
       OR (m.source_a_id IS NULL AND m.source_a_result IS NOT NULL)
       OR (m.source_b_id IS NOT NULL AND
             (m.source_b_result IS NULL OR m.source_b_result NOT IN ('winner','loser') OR m.team_b_id IS NOT NULL))
       OR (m.source_b_id IS NULL AND m.source_b_result IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'Uma vaga está misturando equipe direta com origem de outra partida.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_temp.acs_bracket_v2_matches m
    WHERE m.bracket_side = 'groups'
      AND (
        NOT EXISTS (
          SELECT 1 FROM pg_temp.acs_bracket_v2_groups g
          WHERE g.id = m.group_id
            AND m.team_a_id = ANY(g.team_ids)
            AND m.team_b_id = ANY(g.team_ids)
        )
        OR m.source_a_id IS NOT NULL
        OR m.source_b_id IS NOT NULL
      )
  ) THEN
    RAISE EXCEPTION 'Um confronto de grupo contém equipes que não pertencem ao grupo.';
  END IF;

  IF EXISTS (
    SELECT team_id
    FROM (
      SELECT team_a_id AS team_id
      FROM pg_temp.acs_bracket_v2_matches
      WHERE bracket_side <> 'groups' AND source_a_id IS NULL AND team_a_id IS NOT NULL
      UNION ALL
      SELECT team_b_id
      FROM pg_temp.acs_bracket_v2_matches
      WHERE bracket_side <> 'groups' AND source_b_id IS NULL AND team_b_id IS NOT NULL
    ) assigned
    GROUP BY team_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Uma equipe foi escalada manualmente em mais de uma vaga do chaveamento.';
  END IF;

  IF EXISTS (
    SELECT team_id
    FROM (
      SELECT team_a_id AS team_id
      FROM pg_temp.acs_bracket_v2_matches
      WHERE team_a_id IS NOT NULL
      UNION ALL
      SELECT team_b_id
      FROM pg_temp.acs_bracket_v2_matches
      WHERE team_b_id IS NOT NULL
    ) assigned
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tournament_registrations r
      WHERE r.tournament_id = p_tournament_id
        AND r.team_id = assigned.team_id
        AND r.status = 'approved'
    )
  ) THEN
    RAISE EXCEPTION 'O chaveamento contém uma equipe sem inscrição aprovada.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_temp.acs_bracket_v2_matches m
    WHERE m.source_a_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.acs_bracket_v2_matches src
        WHERE src.id = m.source_a_id AND src.bracket_side <> 'groups'
      )
       OR m.source_b_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.acs_bracket_v2_matches src
        WHERE src.id = m.source_b_id AND src.bracket_side <> 'groups'
      )
  ) THEN
    RAISE EXCEPTION 'Uma conexão aponta para uma partida inexistente ou inválida.';
  END IF;

  IF EXISTS (
    SELECT source_id, source_result
    FROM (
      SELECT source_a_id AS source_id, source_a_result AS source_result
      FROM pg_temp.acs_bracket_v2_matches WHERE source_a_id IS NOT NULL
      UNION ALL
      SELECT source_b_id, source_b_result
      FROM pg_temp.acs_bracket_v2_matches WHERE source_b_id IS NOT NULL
    ) links
    GROUP BY source_id, source_result
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'O vencedor ou perdedor de uma partida só pode avançar para uma vaga.';
  END IF;

  CREATE TEMP TABLE acs_bracket_v2_edges (
    source_id uuid NOT NULL,
    target_id uuid NOT NULL,
    source_result text NOT NULL,
    target_slot text NOT NULL,
    PRIMARY KEY (source_id, source_result),
    UNIQUE (target_id, target_slot)
  ) ON COMMIT DROP;

  INSERT INTO pg_temp.acs_bracket_v2_edges(source_id,target_id,source_result,target_slot)
  SELECT source_a_id,id,source_a_result,'A'
  FROM pg_temp.acs_bracket_v2_matches WHERE source_a_id IS NOT NULL
  UNION ALL
  SELECT source_b_id,id,source_b_result,'B'
  FROM pg_temp.acs_bracket_v2_matches WHERE source_b_id IS NOT NULL;

  IF EXISTS (
    WITH RECURSIVE walk(origin,node,path,cycle) AS (
      SELECT source_id,target_id,ARRAY[source_id,target_id],source_id=target_id
      FROM pg_temp.acs_bracket_v2_edges
      UNION ALL
      SELECT w.origin,e.target_id,w.path||e.target_id,e.target_id=ANY(w.path)
      FROM walk w
      JOIN pg_temp.acs_bracket_v2_edges e ON e.source_id=w.node
      WHERE NOT w.cycle
    )
    SELECT 1 FROM walk WHERE cycle
  ) THEN
    RAISE EXCEPTION 'As conexões entre partidas criariam um ciclo.';
  END IF;

  CREATE TEMP TABLE acs_bracket_v2_schedules (
    match_id uuid PRIMARY KEY,
    after_match_id uuid
  ) ON COMMIT DROP;

  INSERT INTO pg_temp.acs_bracket_v2_schedules(match_id,after_match_id)
  SELECT
    id,
    CASE WHEN coalesce(config->'schedule'->>'mode','none')='after'
      THEN nullif(config->'schedule'->>'after_match_id','')::uuid
      ELSE NULL END
  FROM pg_temp.acs_bracket_v2_matches;

  IF EXISTS (
    SELECT 1
    FROM pg_temp.acs_bracket_v2_matches m
    WHERE coalesce(m.config->'schedule'->>'mode','none') NOT IN ('none','fixed','after')
       OR (coalesce(m.config->'schedule'->>'mode','none')='fixed' AND
           (nullif(m.config->'schedule'->>'starts_at','') IS NULL OR
            nullif(m.config->'schedule'->>'time_zone','') IS NULL))
       OR (coalesce(m.config->'schedule'->>'mode','none')='after' AND
           (nullif(m.config->'schedule'->>'after_match_id','') IS NULL OR
            nullif(m.config->'schedule'->>'after_match_id','')::uuid = m.id))
  ) THEN
    RAISE EXCEPTION 'Uma programação possui data, horário ou dependência inválida.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_temp.acs_bracket_v2_schedules s
    WHERE s.after_match_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_matches m WHERE m.id=s.after_match_id)
  ) THEN
    RAISE EXCEPTION 'Uma partida está programada após uma partida que não existe mais.';
  END IF;

  IF EXISTS (
    WITH RECURSIVE walk(origin,node,path,cycle) AS (
      SELECT match_id,after_match_id,ARRAY[match_id,after_match_id],match_id=after_match_id
      FROM pg_temp.acs_bracket_v2_schedules WHERE after_match_id IS NOT NULL
      UNION ALL
      SELECT w.origin,s.after_match_id,w.path||s.after_match_id,s.after_match_id=ANY(w.path)
      FROM walk w
      JOIN pg_temp.acs_bracket_v2_schedules s ON s.match_id=w.node
      WHERE s.after_match_id IS NOT NULL AND NOT w.cycle
    )
    SELECT 1 FROM walk WHERE cycle
  ) THEN
    RAISE EXCEPTION 'As dependências de horário criariam um ciclo.';
  END IF;

  SELECT * INTO v_stage
  FROM public.tournament_stages
  WHERE tournament_id=p_tournament_id
    AND config->>'editor'='acs_bracket_v2'
  ORDER BY stage_order
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT * INTO v_stage
    FROM public.tournament_stages
    WHERE tournament_id=p_tournament_id AND stage_order=1
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
      IF EXISTS (
        SELECT 1 FROM public.tournament_bracket_nodes
        WHERE stage_id=v_stage.id
          AND (match_id IS NOT NULL OR status IN ('live','completed'))
      ) THEN
        RAISE EXCEPTION 'A estrutura antiga já possui resultados reais e não pode ser apagada.';
      END IF;
      DELETE FROM public.tournament_standings WHERE stage_id=v_stage.id;
      DELETE FROM public.tournament_stage_teams WHERE stage_id=v_stage.id;
      DELETE FROM public.tournament_bracket_nodes WHERE stage_id=v_stage.id;
      DELETE FROM public.tournament_groups WHERE stage_id=v_stage.id;
      UPDATE public.tournament_stages
      SET name='Chaveamento',
          format=CASE WHEN EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_matches WHERE bracket_side IN ('upper','lower','grand_final'))
                      THEN 'double_elimination' ELSE 'round_robin' END,
          config=jsonb_build_object('editor','acs_bracket_v2','version',1)
      WHERE id=v_stage.id
      RETURNING * INTO v_stage;
    ELSE
      INSERT INTO public.tournament_stages(
        tournament_id,stage_order,name,format,status,config
      )
      VALUES(
        p_tournament_id,1,'Chaveamento',
        CASE WHEN EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_matches WHERE bracket_side IN ('upper','lower','grand_final'))
             THEN 'double_elimination' ELSE 'round_robin' END,
        'draft',jsonb_build_object('editor','acs_bracket_v2','version',1)
      )
      RETURNING * INTO v_stage;
      v_created_stage := true;
    END IF;
  END IF;

  v_stage_id := v_stage.id;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_bracket_nodes old
    WHERE old.stage_id=v_stage_id
      AND (old.match_id IS NOT NULL OR old.status IN ('live','completed'))
      AND NOT EXISTS (
        SELECT 1
        FROM pg_temp.acs_bracket_v2_matches m
        WHERE m.id=old.id
          AND m.bracket_side=old.bracket_side
          AND m.group_id IS NOT DISTINCT FROM old.group_id
          AND m.round_number=old.round_number
          AND m.match_number=old.match_number
          AND m.team_a_id IS NOT DISTINCT FROM old.team_a_id
          AND m.team_b_id IS NOT DISTINCT FROM old.team_b_id
          AND m.source_a_id IS NOT DISTINCT FROM old.team_a_source_node_id
          AND m.source_a_result IS NOT DISTINCT FROM old.team_a_source_result
          AND m.source_b_id IS NOT DISTINCT FROM old.team_b_source_node_id
          AND m.source_b_result IS NOT DISTINCT FROM old.team_b_source_result
          AND coalesce((SELECT target_id FROM pg_temp.acs_bracket_v2_edges e WHERE e.source_id=old.id AND e.source_result='winner'),NULL)
                IS NOT DISTINCT FROM old.next_winner_node_id
          AND coalesce((SELECT target_slot FROM pg_temp.acs_bracket_v2_edges e WHERE e.source_id=old.id AND e.source_result='winner'),NULL)
                IS NOT DISTINCT FROM old.next_winner_slot
          AND coalesce((SELECT target_id FROM pg_temp.acs_bracket_v2_edges e WHERE e.source_id=old.id AND e.source_result='loser'),NULL)
                IS NOT DISTINCT FROM old.next_loser_node_id
          AND coalesce((SELECT target_slot FROM pg_temp.acs_bracket_v2_edges e WHERE e.source_id=old.id AND e.source_result='loser'),NULL)
                IS NOT DISTINCT FROM old.next_loser_slot
      )
  ) THEN
    RAISE EXCEPTION 'Uma partida já iniciada ou concluída seria alterada ou removida. Preserve-a e edite somente partidas futuras.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tournament_bracket_nodes old
    WHERE old.stage_id=v_stage_id AND old.bracket_side='groups'
      AND (old.match_id IS NOT NULL OR old.status IN ('live','completed'))
      AND NOT EXISTS (
        SELECT 1 FROM pg_temp.acs_bracket_v2_matches m
        WHERE m.id=old.id AND m.group_id=old.group_id
          AND m.team_a_id IS NOT DISTINCT FROM old.team_a_id
          AND m.team_b_id IS NOT DISTINCT FROM old.team_b_id
      )
  ) THEN
    RAISE EXCEPTION 'A composição de um grupo com resultados não pode ser alterada.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tournament_bracket_nodes old
    WHERE old.stage_id=v_stage_id
      AND (old.match_id IS NOT NULL OR old.status IN ('live','completed'))
      AND NOT EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_matches m WHERE m.id=old.id)
  ) THEN
    RAISE EXCEPTION 'Uma partida com resultado não pode ser apagada.';
  END IF;

  INSERT INTO public.tournament_groups(id,stage_id,name,sort_order,config)
  SELECT id,v_stage_id,name,sort_order,jsonb_build_object('editor','acs_bracket_v2')
  FROM pg_temp.acs_bracket_v2_groups
  ON CONFLICT(id) DO UPDATE SET
    name=excluded.name,
    sort_order=excluded.sort_order,
    config=excluded.config;

  IF EXISTS (
    SELECT 1 FROM public.tournament_bracket_nodes
    WHERE stage_id=v_stage_id AND (match_id IS NOT NULL OR status IN ('live','completed'))
      AND bracket_side='groups'
  ) AND EXISTS (
    SELECT 1
    FROM public.tournament_stage_teams old
    WHERE old.stage_id=v_stage_id
      AND NOT EXISTS (
        SELECT 1
        FROM pg_temp.acs_bracket_v2_groups g
        CROSS JOIN LATERAL unnest(g.team_ids) AS members(team_id)
        WHERE g.id=old.group_id AND members.team_id=old.team_id
      )
  ) THEN
    RAISE EXCEPTION 'Não altere equipes de um grupo depois que seus resultados forem registrados.';
  END IF;

  DELETE FROM public.tournament_stage_teams st
  WHERE st.stage_id=v_stage_id
    AND NOT EXISTS (
      SELECT 1
      FROM pg_temp.acs_bracket_v2_groups g
      CROSS JOIN LATERAL unnest(g.team_ids) AS members(team_id)
      WHERE members.team_id=st.team_id
    );

  INSERT INTO public.tournament_stage_teams(stage_id,group_id,team_id,seed,config)
  SELECT v_stage_id,g.id,members.team_id,members.ordinality::integer,
         jsonb_build_object('editor','acs_bracket_v2')
  FROM pg_temp.acs_bracket_v2_groups g
  CROSS JOIN LATERAL unnest(g.team_ids) WITH ORDINALITY AS members(team_id,ordinality)
  ON CONFLICT(stage_id,team_id) DO UPDATE SET
    group_id=excluded.group_id,
    seed=excluded.seed,
    config=excluded.config;

  UPDATE public.tournament_bracket_nodes
  SET team_a_source_node_id=NULL,
      team_a_source_result=NULL,
      team_b_source_node_id=NULL,
      team_b_source_result=NULL,
      next_winner_node_id=NULL,
      next_winner_slot=NULL,
      next_loser_node_id=NULL,
      next_loser_slot=NULL,
      round_number=round_number+1000000,
      match_number=match_number+1000000
  WHERE stage_id=v_stage_id;

  DELETE FROM public.tournament_bracket_nodes old
  WHERE old.stage_id=v_stage_id
    AND NOT EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_matches m WHERE m.id=old.id)
    AND old.match_id IS NULL
    AND old.status NOT IN ('live','completed');

  INSERT INTO public.tournament_bracket_nodes(
    id,tournament_id,stage_id,group_id,bracket_side,round_number,match_number,
    team_a_id,team_b_id,team_a_source_node_id,team_a_source_result,
    team_b_source_node_id,team_b_source_result,
    next_winner_node_id,next_winner_slot,next_loser_node_id,next_loser_slot,
    match_id,winner_team_id,status,config,updated_at
  )
  SELECT
    m.id,p_tournament_id,v_stage_id,m.group_id,m.bracket_side,m.round_number,m.match_number,
    CASE
      WHEN m.source_a_id IS NULL THEN m.team_a_id
      WHEN source_a.status='completed' AND source_a.winner_team_id IS NOT NULL THEN
        CASE WHEN m.source_a_result='winner' THEN source_a.winner_team_id
             WHEN source_a.winner_team_id=source_a.team_a_id THEN source_a.team_b_id
             ELSE source_a.team_a_id END
      ELSE NULL
    END,
    CASE
      WHEN m.source_b_id IS NULL THEN m.team_b_id
      WHEN source_b.status='completed' AND source_b.winner_team_id IS NOT NULL THEN
        CASE WHEN m.source_b_result='winner' THEN source_b.winner_team_id
             WHEN source_b.winner_team_id=source_b.team_a_id THEN source_b.team_b_id
             ELSE source_b.team_a_id END
      ELSE NULL
    END,
    m.source_a_id,m.source_a_result,m.source_b_id,m.source_b_result,
    winner_link.target_id,winner_link.target_slot,
    loser_link.target_id,loser_link.target_slot,
    existing.match_id,existing.winner_team_id,
    CASE
      WHEN existing.status IN ('completed','live') THEN existing.status
      WHEN (CASE
        WHEN m.source_a_id IS NULL THEN m.team_a_id
        WHEN source_a.status='completed' AND source_a.winner_team_id IS NOT NULL THEN
          CASE WHEN m.source_a_result='winner' THEN source_a.winner_team_id
               WHEN source_a.winner_team_id=source_a.team_a_id THEN source_a.team_b_id
               ELSE source_a.team_a_id END
        ELSE NULL END) IS NOT NULL
       AND (CASE
        WHEN m.source_b_id IS NULL THEN m.team_b_id
        WHEN source_b.status='completed' AND source_b.winner_team_id IS NOT NULL THEN
          CASE WHEN m.source_b_result='winner' THEN source_b.winner_team_id
               WHEN source_b.winner_team_id=source_b.team_a_id THEN source_b.team_b_id
               ELSE source_b.team_a_id END
        ELSE NULL END) IS NOT NULL THEN 'ready'
      ELSE 'pending'
    END,
    coalesce(m.config,'{}'::jsonb)||jsonb_build_object('editor','acs_bracket_v2'),
    now()
  FROM pg_temp.acs_bracket_v2_matches m
  LEFT JOIN public.tournament_bracket_nodes existing ON existing.id=m.id
  LEFT JOIN public.tournament_bracket_nodes source_a ON source_a.id=m.source_a_id
  LEFT JOIN public.tournament_bracket_nodes source_b ON source_b.id=m.source_b_id
  LEFT JOIN LATERAL (
    SELECT target_id,target_slot
    FROM pg_temp.acs_bracket_v2_edges
    WHERE source_id=m.id AND source_result='winner'
  ) winner_link ON true
  LEFT JOIN LATERAL (
    SELECT target_id,target_slot
    FROM pg_temp.acs_bracket_v2_edges
    WHERE source_id=m.id AND source_result='loser'
  ) loser_link ON true
  ON CONFLICT(id) DO UPDATE SET
    tournament_id=excluded.tournament_id,
    stage_id=excluded.stage_id,
    group_id=excluded.group_id,
    bracket_side=excluded.bracket_side,
    round_number=excluded.round_number,
    match_number=excluded.match_number,
    team_a_id=excluded.team_a_id,
    team_b_id=excluded.team_b_id,
    team_a_source_node_id=excluded.team_a_source_node_id,
    team_a_source_result=excluded.team_a_source_result,
    team_b_source_node_id=excluded.team_b_source_node_id,
    team_b_source_result=excluded.team_b_source_result,
    next_winner_node_id=excluded.next_winner_node_id,
    next_winner_slot=excluded.next_winner_slot,
    next_loser_node_id=excluded.next_loser_node_id,
    next_loser_slot=excluded.next_loser_slot,
    status=excluded.status,
    config=excluded.config,
    updated_at=now();

  DELETE FROM public.tournament_groups old
  WHERE old.stage_id=v_stage_id
    AND NOT EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_groups g WHERE g.id=old.id);

  UPDATE public.tournament_stages
  SET name='Chaveamento',
      format=CASE WHEN EXISTS (SELECT 1 FROM pg_temp.acs_bracket_v2_matches WHERE bracket_side IN ('upper','lower','grand_final'))
                  THEN 'double_elimination' ELSE 'round_robin' END,
      config=jsonb_build_object('editor','acs_bracket_v2','version',1)
  WHERE id=v_stage_id;

  RETURN jsonb_build_object(
    'status','saved',
    'stage_id',v_stage_id,
    'groups',v_group_count,
    'matches',v_match_count,
    'created_stage',v_created_stage
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.acs_admin_save_bracket_v2(uuid,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acs_admin_save_bracket_v2(uuid,jsonb,jsonb) TO authenticated;

DROP TABLE IF EXISTS public.tournament_board_documents;
