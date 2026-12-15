# Automações da Extensão Bíblia Sagrada (`momai-biblia-sagrada`)

Este documento descreve os eventos e as ações que a extensão Bíblia Sagrada oferece para automações: 4 eventos que ela emite e 9 ferramentas que uma automação pode chamar. As 3 ferramentas restantes do manifest são de sincronização da interface e não devem ser usadas em automações (ver a última seção).

As ferramentas respondem na tradução que o leitor está exibindo no momento (português Almeida, inglês King James Version, espanhol Reina-Valera 1909, francês Louis Segond 1910, alemão Lutherbibel 1912 ou italiano Riveduta 1927). Se nenhuma tradução tiver sido sincronizada, o padrão é português (Almeida). Quando a resposta trouxer `translation`, use esse valor como a tradução do texto retornado.

## 1. Eventos (triggers)

| Evento | Quando é emitido | Campos |
|---|---|---|
| `bible_daily_verse` | Quando um versículo devocional é sorteado por `get_random_verse` ou exibido na interface como versículo do dia | `reference`, `text`, `book`, `chapter`, `verse` |
| `bible_reading_progress` | Quando o ponto de leitura muda de livro ou de capítulo. Não é emitido a cada versículo | `book`, `chapter`, `testament` |
| `bible_bookmark_created` | Quando um marcador novo é criado. Um versículo já marcado não emite o evento de novo | `reference`, `text`, `book` |
| `bible_bookmark_removed` | Quando um marcador é removido | `bookmarkId`, `reference` |

Estes eventos podem ser combinados com outros gatilhos e condições no hub de automações da MomAI.

## 2. Ações (ferramentas)

### `search_bible`
- Pesquisa passagens, palavras-chave, frases ou referências na Bíblia, na tradução ativa do leitor.
- Entrada: `query` (obrigatório), `testament` opcional (`AT`, `NT` ou `ALL`), `limit` opcional (1 a 50, padrão 10).
- Exemplo de entrada:
  ```json
  { "query": "amor de Deus", "testament": "NT", "limit": 5 }
  ```

### `get_verse`
- Retorna o texto exato e a referência de um versículo específico.
- Entrada: `book` (obrigatório; nome ou abreviação, ex: "João", "jo"), `chapter` (obrigatório), `verse` (obrigatório).
- Exemplo de entrada:
  ```json
  { "book": "João", "chapter": 3, "verse": 16 }
  ```

### `get_chapter`
- Retorna todos os versículos de um capítulo.
- Entrada: `book` (obrigatório; nome ou abreviação), `chapter` (obrigatório).
- Exemplo de entrada:
  ```json
  { "book": "Salmos", "chapter": 23 }
  ```

### `get_random_verse`
- Retorna um versículo aleatório para reflexão ou devocional do dia. Emite o evento `bible_daily_verse`.
- Entrada: `testament` opcional (`AT`, `NT` ou `ALL`).
- Exemplo de entrada:
  ```json
  { "testament": "ALL" }
  ```

### `get_last_reading`
- Retorna onde o usuário parou a última leitura.
- Entrada: nenhuma.
- Exemplo de entrada: `{}`

### `list_bookmarks`
- Lista os versículos marcados ou favoritados pelo usuário.
- Entrada: `book` opcional (filtro por nome ou abreviação do livro).
- Exemplo de entrada:
  ```json
  { "book": "Romanos" }
  ```

### `add_bookmark`
- Adiciona um versículo aos marcadores do usuário. Emite `bible_bookmark_created` apenas quando o marcador é novo.
- Entrada: `book`, `chapter`, `verse` (obrigatórios); `note` opcional (anotação pessoal).
- Exemplo de entrada:
  ```json
  { "book": "Salmos", "chapter": 91, "verse": 1, "note": "Versículo de proteção" }
  ```

### `remove_bookmark`
- Remove um marcador do usuário. Emite `bible_bookmark_removed`.
- Entrada: `id` (obrigatório; id do marcador retornado por `list_bookmarks` ou `add_bookmark`).
- Exemplo de entrada:
  ```json
  { "id": "sl-91-1" }
  ```

### `set_last_reading`
- Registra o ponto de leitura do usuário (livro, capítulo e, opcionalmente, versículo). Emite `bible_reading_progress` quando o livro ou o capítulo muda. Use somente quando a automação tiver uma posição de leitura clara para salvar.
- Entrada: `bookId` (obrigatório; número de 1 a 66), `chapter` (obrigatório), `verse` (opcional). Atenção: aqui o livro é o `bookId` numérico, diferente do `book` textual das outras ferramentas.
- Exemplo de entrada:
  ```json
  { "bookId": 45, "chapter": 8, "verse": 28 }
  ```

## 3. Exemplos de fluxos

### Devocional diário (por horário)
1. Gatilho: horário agendado, por exemplo 07:00 todos os dias.
2. Ação: chamar `get_random_verse`.
3. Ação seguinte: enviar o versículo recebido como notificação ou mensagem de bom dia.

Se o gatilho for o próprio evento `bible_daily_verse`, não chame `get_random_verse` de novo: o texto já vem no evento. Basta notificar com `reference` e `text` do payload.

### Registro de estudo ao marcar um versículo
1. Gatilho: `bible_bookmark_created`.
2. Ação: registrar `reference` e `text` do payload nas notas de estudo do usuário, ou montar um comentário devocional a partir do trecho marcado.

### Lembrete de continuação da leitura
1. Gatilho: início da sessão do usuário no MomAI.
2. Ação: chamar `get_last_reading`.
3. Apresentação: informar onde o usuário parou e perguntar se ele quer continuar de lá, por exemplo: "Sua última leitura bíblica foi em Romanos 8. Gostaria de continuar de onde parou?"

## 4. Notas

- A Harpa Cristã é somente leitura na interface: não há ferramenta nem evento de hinos para automações. O catálogo tem 640 hinos, com tradução parcial por idioma (inglês 640, espanhol 320, francês 244, alemão 229, italiano 2, além do português original); os hinos sem tradução no idioma escolhido aparecem em português.
- Ferramentas de sincronização da interface, que não devem ser usadas em automações: `import_bookmarks` (a interface envia marcadores locais ao worker), `report_daily_verse` (a interface avisa que o versículo do dia foi exibido, emitindo `bible_daily_verse`) e `set_active_language` (a interface informa a tradução ativa do leitor, para que as respostas citem o mesmo texto da tela).
