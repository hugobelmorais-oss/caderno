# Caderno

App de notas em Markdown, feito para substituir as notas do TickTick: nota rápida com data e hora, modelos prontos, busca por texto e por data, exportação para PDF, Word e Google Docs, e sincronização com uma pasta do Google Drive. Abre como janela própria (PWA) no computador e no celular. Funciona offline.

Não tem servidor nem conta própria: as notas ficam no aparelho e, se você conectar o Drive, também na pasta **Caderno** do seu Drive, como arquivos `.md` (com data de criação e de atualização no cabeçalho). Anexos ficam fora do app (PDFs e referências vão para o Zotero).

## Testar no computador (sem Drive)
```
cd claude/caderno
python3 -m http.server 8765
```
Abra `http://localhost:8765` no navegador. Para instalar como janela própria: menu do Chrome/Chromium → "Instalar Caderno". (No Zen/Firefox, use como aba fixada.)

## Ligar ao Google Drive (uma vez)
1. Em console.cloud.google.com, crie um projeto (pode ser na conta pessoal) e ative a **Google Drive API**.
2. Tela de consentimento OAuth: tipo **Externo**, modo de teste, e adicione sua conta (institucional e/ou pessoal) como usuário de teste. Se a UFPB bloquear apps externos no Workspace, use a conta pessoal ou peça liberação ao NTI.
3. Credenciais → criar **ID do cliente OAuth** → tipo "Aplicativo da Web". Em "Origens JavaScript autorizadas", inclua `http://localhost:8765` e o endereço onde o app for publicado (https).
   Para o iPhone, inclua também, em "URIs de redirecionamento autorizados", o endereço do app publicado, terminando em `/` (ex.: `https://usuario.github.io/caderno/`).
4. No app: ⚙ → cole o ID do cliente → **Conectar e sincronizar**.

O app usa só o escopo `drive.file`: enxerga apenas os arquivos que ele mesmo criou na pasta Caderno. O ID do cliente não é segredo, mas fica só no navegador (não vai para este repositório).

## Celular
Precisa de endereço https (ex.: GitHub Pages). No iPhone: Safari → Compartilhar → Adicionar à Tela de Início. No Android: menu → Instalar app.

## O que ainda não foi testado
- A sincronização com o Drive (depende do passo "Ligar ao Google Drive" e da conta).
- Instalação no iPhone e no Android.
- O PDF foi testado só até a chamada de impressão do navegador.

## Notas técnicas
- Fuso fixo America/Fortaleza; datas dd/mm/aaaa.
- Conflito (mesma nota editada nos dois lados): guarda as duas versões.
- Excluir manda para a lixeira do app; no Drive, o arquivo vai para a lixeira do Drive (recuperável por 30 dias).
- Word: A4, Arial 11, margens 3/3/2/2 cm; títulos reais do Word. Timbre UFPB/CCJ não está incluído.
- Bibliotecas embutidas em `vendor/`: marked (MIT) e docx (MIT).
- Modelos iniciais foram inferidos do repositório (relatoria, palestra, aula, fichamento, orientação); edite-os em "+ Modelo" → "Editar modelos".
