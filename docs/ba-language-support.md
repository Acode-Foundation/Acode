# BA LANGUAGE support in Acode

Acode includes native CodeMirror support for BA LANGUAGE (`.bal`) files and a
bundled Web Worker language server. No community plugin or external runtime is
required for syntax highlighting or the built-in editor intelligence.

## Editor support

- `.bal` files select the **BA LANGUAGE** mode automatically.
- Keywords, built-ins, types, strings, numbers, booleans, comments and operators
  receive syntax highlighting.
- Bracket matching and automatic bracket closing use CodeMirror language data.

## Built-in language server

The **BA LANGUAGE (BAL Web Worker)** server is listed under Settings → Language
Servers → Built-in servers. It runs offline in Acode's Web Worker runtime and
provides keyword and built-in completion, same-file declarations, hover help,
function signature help, go to definition, document symbols and basic delimiter
and unterminated-string diagnostics.

The worker is intentionally self-contained. It does not execute BAL programs;
execution remains the responsibility of the BA LANGUAGE interpreter/runtime.
