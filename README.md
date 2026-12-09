# Amenduin ACS 4.0 — Partidas e estatísticas oficiais

Atualização incremental sobre a ACS 3.3.1. Adiciona registro administrativo de partidas, histórico público e recálculo automático das estatísticas competitivas a partir dos confrontos concluídos.

## O que entra nesta versão

- Nova página **Partidas** com placares, mapa, formato, data, jogadores participantes e K/D/A individual.
- Formulário de registro visível somente para administradores autenticados e reconhecidos pelo banco (`acs_is_admin`).
- Registro transacional via RPC protegida `acs_admin_record_match`: cria a partida e suas linhas individuais em uma única operação.
- Exclusão administrativa de partida via `acs_admin_delete_match`; os agregados dos jogadores são recalculados após a exclusão.
- Recálculo de partidas, kills, deaths, K/D, ADR, HS%, win rate, MVPs, first kills/deaths, clutches e Rating AM.
- Acesso público somente para leitura de partidas e estatísticas. Não são concedidas permissões de escrita direta a usuários comuns.

## Rating AM — fórmula inicial

O Rating AM provisório (0–100) é composto por K/D (35%), ADR (25%), HS% (15%), win rate (20%) e MVPs por partida (5%). K/D é normalizado como K/D × 50; ADR como ADR ÷ 1,5; HS% como HS% ÷ 0,6; cada componente é limitado ao intervalo 0–100. A fórmula é explícita e poderá ser calibrada depois de haver uma amostra razoável de partidas. Não deve ser interpretada como métrica oficial de terceiros.

## Instalação

1. Faça backup do banco Supabase antes de qualquer migration.
2. No Supabase → SQL Editor, execute **`acs-4.0-matches-migration.sql`**. Essa migration pressupõe que o schema original e as migrations ACS 3.0, 3.1, 3.2 e 3.3/3.3.1 já foram aplicados.
3. Extraia o ZIP e envie o conteúdo da pasta `amenduin_acs` para a raiz do repositório GitHub Pages, substituindo os arquivos correspondentes. `index.html` deve ficar diretamente na raiz.
4. Preserve o `supabase-config.js` que já está publicado, com a URL e a publishable/anon key do seu projeto. Não use uma chave `service_role` no navegador.
5. Aguarde o GitHub Pages publicar e atualize com Ctrl+F5.
6. Entre com a conta administradora. Abra **Administração** e registre a partida. A página pública **Partidas** exibe os confrontos registrados.

**Não execute novamente `supabase-schema.sql` nem as migrations antigas.** A migration 4.0 é incremental.

## Como registrar uma partida

1. Entre na conta administradora e abra **Administração**.
2. Preencha Equipe A, Equipe B, placar, mapa, formato e data/hora.
3. Para cada jogador participante, escolha o lado A ou B e informe K, D, A, ADR, HS%, MVP, FK, FD e clutches. Deixe “Não participou” para os demais.
4. Clique em **Registrar partida e atualizar rankings**.
5. Confira a partida na página **Partidas** e os números nos perfis/rankings.

O sistema exige placar com vencedor e ao menos um jogador participante. K/D/A e contagens devem ser inteiros não negativos. ADR e HS% podem ficar em branco se não houver dado confiável.

## Limites conhecidos

- A tela registra partidas já concluídas; não é integração automática com servidor CS2, Steam ou FACEIT.
- Nomes das equipes e placar são informados pelo administrador. O sistema não valida o resultado contra uma API externa.
- O Rating AM é uma fórmula inicial transparente, não um modelo calibrado. Ajuste pesos e normalizações após acumular dados.
- O campo de data/hora é salvo no fuso do navegador convertido para UTC.
- A validação final deve ser feita no projeto Supabase real. O pacote foi verificado estaticamente; não temos acesso ao banco do usuário para executar a migration ou simular permissões reais.


## ACS 4.1 — Partidas públicas e registro corrigido

1. Execute `acs-4.1-matches-public-migration.sql` no Supabase SQL Editor.
2. Substitua os arquivos do site pelos arquivos desta pasta, preservando seu `supabase-config.js`.
3. A seção **Partidas** agora contém o formulário de registro (visível somente para administradores), o histórico público e uma tabela pública de estatísticas.
4. Jogadores comuns podem consultar resultados e estatísticas, mas não registrar nem excluir partidas.

A migration é incremental e reaplicável. Não execute novamente `supabase-schema.sql`.

## ACS 4.2 — equipes, séries e desempenho por mapa/lado

1. Faça backup do projeto atual.
2. No Supabase SQL Editor, execute `acs-4.2-team-series-migration.sql` depois das migrations 3.1, 3.3/3.3.1 e 4.1.
3. Preserve o seu `supabase-config.js` atual. Não substitua URL nem Publishable/anon key pelos valores de exemplo.
4. Substitua os arquivos do site pelos arquivos desta versão e publique o commit no GitHub Pages.

A atualização torna equipes e elencos legíveis publicamente, adiciona seletores de equipes e mapas no registro, registra placares dos dois tempos e prorrogações, e cria ranking de equipes e estatísticas de mapas fortes/fracos. A taxa TR/CT dos jogadores é calculada com base nos rounds ganhos e disputados pelo lado da equipe que representaram. MD2 aceita empate em 1–1. A migration também ajusta a restrição antiga da coluna `best_of` para aceitar o formato MD2 sem perder suporte a registros MD5 antigos. Em MD3, informe dois mapas se a série terminar 2–0 ou três mapas se terminar 2–1.

O formulário oferece MD1, MD2 e MD3: MD1 exige um mapa; MD2 exige dois mapas e pode terminar 1–1; MD3 aceita dois mapas (2–0) ou três mapas (2–1). Em cada mapa, o primeiro tempo soma 12 rounds; o segundo tempo pode terminar antes de 12 quando uma equipe alcança 13. Se o regulamento terminar 12–12, preencha a prorrogação MR3. Para prorrogações sucessivas, informe o total de rounds ganhos em TR e CT de cada equipe; os totais precisam corresponder a blocos completos de 6 rounds.

O ranking de equipes usa 75% de taxa de vitórias em séries e 25% de diferencial médio de mapas vencidos. Mapas fortes/fracos só são destacados após pelo menos duas aparições naquele mapa, evitando destacar um mapa com amostra de uma única partida.

**Importante:** a migration foi preparada para o schema ACS 4.1 e o JavaScript foi validado com `node --check`. Não foi possível executar a migration no projeto Supabase real do usuário nesta sessão. Faça primeiro a migration e teste com uma série de teste antes de cadastrar resultados oficiais.


## ACS 4.2.1 — correções
- Removido o campo de equipe do cadastro/edição de perfil. A equipe passa a ser definida por equipe criada e vínculo real no elenco.
- O contador da página inicial passa a contar registros reais da tabela `teams`.
- Administradores podem excluir qualquer equipe pela página Equipes; capitães continuam podendo excluir a própria equipe.
- Migration `acs-4.2.1-correcao-equipes-mercado.sql`: cria/atualiza `transfer_offers`, corrige a permissão de exclusão administrativa, limpa nomes de equipes sem vínculo real e atualiza o cache do Supabase.

**Atualização:** substitua os arquivos do site pelos arquivos deste pacote, mas mantenha o seu `supabase-config.js` atual. Depois execute o arquivo SQL 4.2.1 inteiro no Supabase. Não execute novamente `supabase-schema.sql` nem migrations antigas.

## ACS 4.3 — Transferências, MD1/MD3/MD5 e estatísticas por mapa

Esta atualização é incremental sobre ACS 4.2.1.

### Alterações

- Aceitar uma proposta de transferência agora move o jogador para `team_members` da equipe do jogador que enviou a proposta. O nome da equipe e o registro de transferência também são atualizados na mesma operação do banco.
- Um jogador precisa pertencer a uma equipe para enviar uma proposta de transferência. Capitães precisam transferir a liderança antes de sair da equipe.
- Removido o limite artificial de integrantes por equipe. Convites podem ser enviados sem capacidade máxima configurada.
- Formatos de partida disponíveis: MD1, MD3 e MD5. MD2 foi removido.
- O registro da partida permite definir, por jogador, equipe, titular/reserva/não jogou.
- K/D/A, ADR, HS%, MVP, first kills/deaths e clutches são registrados separadamente para cada jogador em cada mapa. A tabela pública **Desempenho por mapa** agrega os números por jogador e mapa.
- O histórico público de partidas foi simplificado para mostrar equipes, placar da série e bolinhas por mapa: cada equipe tem sua linha, e o mapa vencido aparece com bolinha branca.

### Instalação ACS 4.3

1. Faça backup do Supabase antes de executar a migration.
2. No SQL Editor, abra uma consulta nova e execute **o arquivo inteiro** `acs-4.3-transferencia-md5-stats-mapa.sql`.
3. Substitua os arquivos do site pelos desta pasta.
4. Preserve o seu `supabase-config.js` atual. Ele não deve ser substituído por arquivo de configuração de exemplo.
5. Publique o site e atualize o navegador com Ctrl+F5.

Não execute novamente `supabase-schema.sql` nem migrations anteriores. Execute somente a migration 4.3 nesta atualização.

A migration foi revisada estaticamente, mas não foi executada no banco Supabase real. Faça a instalação em uma janela de manutenção/backup e confirme o resultado antes de registrar partidas oficiais.


## ACS 4.3.1 — Segurança, transferências e estatísticas por mapa

Atualização incremental sobre a ACS 4.3. **Se você já aplicou a 4.3 e a 4.3.1 no Supabase, não precisa executar nenhuma delas de novo.**

- Aceitar uma proposta só funciona pelo botão Aceitar (função `acs_accept_transfer_offer`). Gravar `accepted` direto na tabela é bloqueado.
- As views públicas (`acs_player_map_stats`, `acs_team_rankings`, `acs_team_map_stats`) agora respeitam as políticas de acesso de quem consulta.
- Visitantes só têm permissão de leitura nas tabelas públicas.
- Histórico de partidas: cada equipe tem sua linha de bolinhas, com o nome da equipe. Bolinha branca = mapa vencido.
- **Desempenho por mapa:** novo filtro por mapa e coluna K/D, para comparar quem rende mais em cada mapa.
- Não é mais possível enviar proposta de transferência para jogador da sua própria equipe.
- Os arquivos `acs-3.3` e `acs-4.1` foram corrigidos: o PIN de ativação não fica mais salvo no arquivo (defina o seu ao instalar do zero) e as aspas escapadas que quebravam o SQL foram removidas.

Instalação em um projeto novo: execute as migrations em ordem (3.0, 3.1, 3.2, 3.3, 4.0, 4.1, 4.2, 4.2.1, 4.3, 4.3.1). Mantenha o seu `supabase-config.js` atual.

## ACS 7.0 — partidas livres e economia

### Partidas
- O registro aceita equipes cadastradas ou equipes avulsas. Para uma equipe avulsa, selecione Equipe avulsa ou deixe a equipe sem cadastro e preencha o campo de nome manual.
- Partidas cadastradas podem ser abertas pelo histórico para consultar placares, estatísticas agregadas e estatísticas individuais de cada mapa.
- Administradores podem excluir uma partida pelo botão Excluir. A exclusão remove os dados dependentes por cascata e recalcula as estatísticas oficiais dos jogadores.

### Economia
- Cada equipe recebe $1.000 por semana na tesouraria reservada à folha salarial. O repasse é contabilizado ao abrir a página Economia pela conta do capitão; semanas não acessadas são acumuladas e creditadas uma única vez.
- O capitão define o salário semanal de cada integrante e aciona Pagar folha semanal. O pagamento só pode ocorrer uma vez por semana, debita a tesouraria e credita a carteira individual em uma única transação.
- Jogadores podem transferir dinheiro entre carteiras individuais para negociações.
- A administração distribui premiações do campeonato para a tesouraria da equipe:
  - 1º: E $400 · D $750 · C $1.500 · B $5.000 · A $10.000 · S $50.000
  - 2º: E $150 · D $300 · C $800 · B $2.700 · A $5.300 · S $28.500
  - 3º e 4º: E $40 · D $140 · C $300 · B $1.400 · A $3.100 · S $12.800
  - 5º (prêmio simbólico): E $10 · D $25 · C $50 · B $100 · A $200 · S $500
- Carteiras, salários e histórico são protegidos por RLS. Alterações de saldo são feitas exclusivamente pelas funções autorizadas do banco; usuários não recebem permissão de escrita direta nas tabelas financeiras.

### Banco
- A migration desta versão está em acs-7.0-economy-migration.sql. Ela já foi aplicada ao projeto Supabase conectado durante o desenvolvimento desta versão. Não a execute novamente nesse mesmo projeto apenas para atualizar o site.
- O repasse semanal usa o fuso America/Sao_Paulo e é atualizado de forma idempotente quando o capitão abre Economia.


## ACS Strategy Lab — biblioteca e editor tático

A página `strategies.html` abre em uma nova guia pelo menu **Criador de mapas**. Ela usa a mesma configuração Supabase e a mesma sessão de autenticação do ACS; o jogador entra com o mesmo e-mail e senha, sem criar uma segunda conta.

- **Biblioteca:** cada jogador consulta, edita e exclui somente as próprias estratégias.
- **Editor:** seleção de mapa/lado, escalação de até dez jogadores, pontos de rota por jogador e linha do tempo animada.
- **Referências de mapa:** BASE TR, BASE CT, BOMB A e BOMB B começam em posições aproximadas e podem ser arrastadas para ajustar o radar.
- **Persistência:** as estratégias são salvas em `public.acs_strategies`; o script `database/acs-strategy-library.sql` cria a tabela e as políticas RLS de propriedade.
- **Mapas:** a versão inicial oferece Ancient, Anubis, Cache, Dust II, Inferno, Mirage e Nuke. Os radars são carregados da biblioteca pública [CS2 Map Icons](https://github.com/MurkyYT/cs2-map-icons), com crédito à Valve pelos recursos do jogo.

No projeto Supabase ACS conectado, a tabela e as políticas foram criadas e verificadas. Em uma instalação separada, execute o script SQL antes de publicar a página.



## ACS Strategy Lab v2 — granadas animadas e colaboração

- **Arremesso separado da movimentação:** no editor, escolha Smoke, Flashbang, HE ou Molotov e clique no alvo. O jogador arremessa da posição marcada na linha do tempo; o clique não cria um novo waypoint.
- **Trajetória e impacto:** um PNG do projétil percorre um arco até o destino e depois dá lugar ao PNG do efeito. A duração após o impacto é Smoke 18 s, Flash 1 s, HE 1 s e Molotov 7 s. Decoy não faz parte do editor.
- **Biblioteca de lineups:** salve um arremesso com nome, mapa, lado, posição de lançamento e alvo; filtre e aplique um lineup em outra estratégia do mesmo mapa.
- **Compartilhamento de equipe:** o proprietário pode compartilhar a estratégia com uma equipe da qual faz parte. Integrantes visualizam em modo de leitura; apenas o proprietário edita ou remove.
- **Histórico:** o banco grava snapshots no primeiro salvamento e antes de cada atualização. O proprietário pode restaurar uma versão; a restauração também preserva o estado anterior.
- **Exportação:** exporte o quadro atual como PNG ou a reprodução inteira como vídeo WebM (quando o navegador oferecer MediaRecorder).

O script de atualização do banco é `database/acs-strategy-lab-v2.sql`. Ele acrescenta compartilhamento, histórico e lineups privados; execute-o após `database/acs-strategy-library.sql` em um projeto novo. No projeto Supabase ACS conectado, as alterações já foram aplicadas e verificadas. Os assets PNG dos projéteis e efeitos ficam em `assets/strategy/grenade-sprites.png`.


## ACS Strategy Lab v3 — correções de gravação, round e navegação

- Todos os sete radares ativos e o subsolo do Nuke são servidos localmente pelo próprio ACS. PNG e WebM não dependem mais de imagens de outro domínio para desenhar no canvas.
- O round é dividido em 30 etapas por padrão. Cada etapa possui a mesma duração (3,833 s por padrão; 30 etapas cobrem os 1:55 do round), pode ser percorrida individualmente ou reproduzida em sequência, e o limite é 60 etapas.
- O cronômetro começa em 1:55. Ao registrar uma ação **Plant da bomba**, a exibição passa para 0:40 e conta o tempo da bomba.
- Mirage usa as coordenadas do arquivo oficial `de_mirage.txt` de `cs2-map-icons/data/radar_info`: T 87/36, CT 28/70, A 54/76 e B 23/28. Estratégias que ainda contêm exatamente os marcadores padrão antigos são migradas ao abrir; marcadores reposicionados manualmente são preservados.
- Caminhos de movimentação são planejados com A* sobre uma máscara raster do radar, com suavização por linha de visão. Waypoints existentes sem rota são recalculados ao abrir o editor.
- O tempo de voo das granadas é uma estimativa visual baseada em distância do radar, escala do mapa, potência de arremesso e obstáculos 2D. Quando a linha direta cruza uma área não caminhável, a visualização usa um arco mais alto; isso não é uma simulação exata da física/colisão do motor CS2.
- O salvamento consulta a sessão Supabase atual, grava explicitamente o proprietário, limita atualizações ao proprietário e exibe código, detalhes e dica do PostgREST quando houver erro.


## ACS Strategy Lab v4 — etapas com tempo calculado por ação

- A timeline não usa mais a barra de segundos para escolher quando uma ação acontece. O jogador seleciona um dos quadrados de etapa e adiciona ações no radar.
- Dentro da mesma etapa, as ações do mesmo jogador acontecem em sequência. Ações de jogadores diferentes são consideradas simultâneas.
- A duração da etapa é o tempo da fila mais longa entre os jogadores. As etapas seguintes começam automaticamente após a duração calculada das anteriores.
- Cada movimentação usa o comprimento da rota A* no radar e uma velocidade de referência: 215 unidades/s com rifle (AK-47) e 250 unidades/s com faca. Segurar posição acrescenta 2 s; plantar acrescenta 3,2 s.
- Um arremesso acrescenta 0,25 s de preparação mais o voo estimado. O efeito da granada continua independente da fila do jogador; o tempo total da animação inclui o fim dos efeitos e, após o plant, os 40 s do timer da bomba.
- A primeira posição registrada para cada jogador é salva como **Posição inicial** (evento de 0 s). Se um ponto intermediário for removido, as rotas seguintes e as origens das granadas daquele jogador são recalculadas; se a rota ficar inviável, a remoção é revertida.
- O quadro da etapa mostra número de eventos e duração estimada; a lista inferior detalha cada ação e permite removê-la. O número de etapas começa em 30, com limite de 60.
- O payload versão 4 grava stageIndex, sequence, duração de deslocamento/ação, rota e dados de arremesso no JSON da própria estratégia; não requer migração de banco de dados.
