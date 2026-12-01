# NOV-2026_ORION

Assistente de voz com uma equipe de 30 agentes, caixa de entrada com triagem, fluxos ao vivo, escritório 3D e o **Olho de Deus** (o mundo ao vivo num globo 3D). Roda no Netlify. Cada pessoa usa no próprio navegador, com a própria conta de e-mail e agenda. Nada é compartilhado entre usuários.

## O que cada pessoa faz (2 minutos)

1. Abre o endereço do ORION no Chrome ou no Edge.
2. Diz o nome e o cargo no primeiro acesso.
3. Em **Conexões**:
   - entra com **Google** (Gmail e Agenda) ou com **Microsoft** (Outlook e Calendário);
   - liga o **cérebro**: cola a própria chave da Anthropic, ou usa a do site, se você liberar;
   - escolhe a **voz**: realista com a ElevenLabs, a do navegador ou sem voz.
4. Opcional: instala como aplicativo pelo menu do navegador, em “Instalar ORION”.

Tudo fica guardado só naquele navegador: perfil, chaves, entregas e preferências. Os e-mails nunca são enviados sem a pessoa, porque o ORION só cria rascunhos.

## Publicar no Netlify (uma vez)

1. Suba esta pasta para um repositório no GitHub.
2. No Netlify, abra **Add new project › Import an existing project**, escolha o repositório e, se a pasta não estiver na raiz, preencha **Base directory** com o nome dela. O resto vem do `netlify.toml`.
3. Em **Project configuration › Environment variables**, crie as variáveis que quiser:

| Variável | Para quê | Obrigatória? |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Login do Google (Gmail e Agenda) | Para quem usa Google |
| `MICROSOFT_CLIENT_ID` | Login da Microsoft (Outlook e Calendário) | Para quem usa Microsoft |
| `ORION_ANTHROPIC_KEY` | Cérebro liberado para todos, na sua conta (chave da Anthropic) | Não: cada pessoa pode usar a própria chave |
| `ELEVENLABS_API_KEY` | Voz realista liberada para todos | Não |
| `ORION_CODIGO` | Código que a pessoa digita em Conexões para usar as suas chaves | Recomendado se você liberar chaves |
| `OPENSKY_CLIENT_ID` e `OPENSKY_CLIENT_SECRET` | Mais consultas de aviões no Olho de Deus | Não |

4. Faça um novo deploy depois de criar as variáveis.

> Sem `ORION_ANTHROPIC_KEY` e `ELEVENLABS_API_KEY`, ninguém gasta da sua conta: cada pessoa cola a própria chave em Conexões. As chaves das variáveis ficam só no servidor e nunca aparecem no navegador.

## Login do Google (Gmail e Google Agenda)

1. Em [console.cloud.google.com](https://console.cloud.google.com), crie um projeto chamado “ORION”.
2. Ative a **Gmail API** e a **Google Calendar API** em **APIs e serviços › Biblioteca**.
3. Em **Tela de consentimento OAuth**, escolha **Externo**, preencha o nome “ORION” e o seu e-mail de suporte e adicione os escopos:
   - `gmail.readonly`
   - `gmail.compose`
   - `calendar.readonly`
   - `openid`, `email` e `profile`
4. Em **Usuários de teste**, adicione o e-mail de cada pessoa que vai usar (até 100).
5. Em **Credenciais › Criar credenciais › ID do cliente OAuth**:
   - tipo: **Aplicativo da Web**;
   - em **Origens JavaScript autorizadas**, coloque o endereço do site (ex.: `https://orion-assistente.netlify.app`).
6. Copie o **ID do cliente** e coloque na variável `GOOGLE_CLIENT_ID`.

Observações importantes:
- Enquanto o app estiver “em teste”, só entram os e-mails da lista de usuários de teste, e o Google mostra um aviso de app não verificado. Para liberar para qualquer pessoa, o Google exige uma verificação, porque o acesso ao Gmail é um escopo restrito.
- O Google libera o acesso por 1 hora de cada vez. Quando vence, o ORION pede de novo no próximo toque da pessoa, numa janela rápida.

## Login da Microsoft (Outlook e Calendário)

1. Em [entra.microsoft.com](https://entra.microsoft.com), abra **Registros de aplicativo › Novo registro**.
2. Nome: “ORION”. Tipos de conta: **Contas em qualquer diretório organizacional e contas Microsoft pessoais**.
3. Em **URI de redirecionamento**, escolha **Aplicativo de página única (SPA)** e coloque `https://orion-assistente.netlify.app/auth.html`.
4. Em **Permissões de API › Microsoft Graph › Permissões delegadas**, adicione `User.Read`, `Mail.ReadWrite` e `Calendars.Read`.
5. Copie o **ID do aplicativo (cliente)** e coloque na variável `MICROSOFT_CLIENT_ID`.

Em contas de empresa, o administrador do Microsoft 365 pode precisar aprovar o app uma vez.

## O que o ORION faz com cada conta

- **E-mail:** lê a caixa de entrada para a triagem e o relatório do dia, abre conversas e cria **rascunhos**. Não envia, não apaga e não move nada.
- **Agenda:** só lê os compromissos do dia.
- **Cérebro:** o texto vai direto do navegador para a Anthropic, com a chave da pessoa, ou passa pela função `/api/claude` do site, com a sua chave.
- **Voz:** o texto falado vai para a ElevenLabs. Sem chave, o navegador fala sozinho.

## Olho de Deus: fontes de dados

Todas são públicas e gratuitas, e o site guarda uma cópia curta para não sobrecarregar ninguém:

| Fonte | O que mostra |
|---|---|
| USGS | Terremotos de 24 h |
| NASA FIRMS | Queimadas de 24 h na América do Sul |
| GDACS | Ciclones, vulcões, enchentes e secas |
| CelesTrak | Satélites, Starlink, GPS e estações espaciais, com posição calculada em tempo real |
| OpenSky | Aviões no ar |
| Open-Meteo | Vento, temperatura, nuvens, chuva, tempo local e maré |
| NASA GIBS | Imagem de satélite de ontem, relevo e luzes à noite |
| OpenStreetMap | Busca por cidade, datacenters, usinas, áreas militares e câmeras mapeadas |
| ViaCEP | Busca por CEP |
| Radio Browser | Rádios perto do lugar, que tocam no navegador |
| CityBikes | Bicicletas compartilhadas |
| Wikimedia Commons | Fotos do lugar |

Se uma fonte sair do ar, a camada mostra “fonte fora do ar”. Nada é inventado.

## Estrutura

```
public/                  site (HTML, JS, bibliotecas e ícones)
  js/platform.js         ponte com Claude, voz, microfone, Gmail/Outlook e armazenamento local
  js/conexoes.js         tela de Conexões
  js/globe.js, olho.js   Olho de Deus
  js/app.js              ORION (núcleo, caixa, fluxos, equipe)
netlify/edge-functions/  config, claude, voz e dados (fontes públicas)
netlify.toml             publicação e cabeçalhos de segurança
```

O mesmo código também roda dentro do Claude como artefato. Lá, ele usa os conectores da própria conta do Claude.
