# Briefing Officer

AI briefings on your favorite news feeds.

## Screenshots

<div align="center">
  <a href="./docs/screenshots/mobile-light.png"><img src="./docs/screenshots/mobile-light.png" width="24%" alt="Mobile light mode" /></a>
  <a href="./docs/screenshots/mobile-dark.png"><img src="./docs/screenshots/mobile-dark.png" width="24%" alt="Mobile dark mode" /></a>
  <br/>
  <a href="./docs/screenshots/desktop-light.png"><img src="./docs/screenshots/desktop-light.png" width="48%" alt="Desktop light mode" /></a>
  <a href="./docs/screenshots/desktop-dark.png"><img src="./docs/screenshots/desktop-dark.png" width="48%" alt="Desktop dark mode" /></a>
</div>

## Features

- 📰 News reader for RSS and Atom feeds, sorted into categories, with OPML import
  and export.
- ✍️ AI writing for every article:
  - **Lead**: one paragraph of at most 80 words on what the article reports.
  - **Text Summary**: 5–12 bullet points with the article's key facts or
    takeaways.
- 🎯 Keyword filters: tell each feed what you're interested in and what not, and
  the AI keeps the rest out of your way.
- 💬 Chat with your articles: ask in plain language and get answers drawn only from
  your own feeds, with links to their sources.
- 🎙️ Voice Mode: talk to the chat hands-free and hear the answers read aloud.
- 🔖 Save articles with "Read Later", or keep them for good with "Star".
- 📊 A dashboard of your reading activity, filtered articles and token usage.
- ⌨️ Keyboard shortcuts on desktop, swipe gestures on mobile.
- 🤖 Works with OpenAI, Azure OpenAI, Anthropic, and any OpenAI-compatible API.
- 👥 Separate accounts for every reader, with optional single sign-on.
- 🌙 Dark mode and a mobile-friendly design.

## Getting Started

```bash
docker run -it --rm \
  -e DATABASE_URL=file:/data/database.sqlite \
  -e AZURE_OPENAI_RESOURCE_NAME=oai-example-dev-001 \
  -e AZURE_OPENAI_API_KEY=lorem-ipsum \
  -e BETTER_AUTH_SECRET=something-random \
  -e BETTER_AUTH_URL=http://localhost:3000 \
  -p 3000:3000 \
  ghcr.io/marcusleg/briefing-officer
```

To deploy to Kubernetes, use the Helm chart. See
[helm-chart/README.md](./helm-chart/README.md) for installation and its values.

### Verifying the Image

The workflow that builds each image signs it with
[cosign](https://docs.sigstore.dev/cosign/), using a short-lived certificate
for the workflow's identity instead of a long-lived key. Images released after
0.24.0 are signed; earlier ones are not. To check that a release image was
built by this repository from its release tag, with cosign 3 or newer:

```bash
VERSION=0.25.0
cosign verify "ghcr.io/marcusleg/briefing-officer:$VERSION" \
  --certificate-identity "https://github.com/marcusleg/briefing-officer/.github/workflows/container-image.yaml@refs/tags/v$VERSION" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

`unstable` images, built from `main`, are signed with
`@refs/heads/main` in place of the tag.

`cosign verify` checks the image a tag points to at that moment, and tags move:
`unstable` with every push to `main`, `latest` with every release. To run
exactly the image you verified, deploy it by the `docker-manifest-digest` in
the command's output:
`ghcr.io/marcusleg/briefing-officer@sha256:<digest>`.

## Configuration

### Application

| Environment Variable            | Description                                                                                                | Default |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------- |
| `DATABASE_URL`                  | URL to the SQLite database.                                                                                |         |
| `FEED_REFRESH_INTERVAL_MINUTES` | Minutes between automatic feed refreshes.                                                                  | `15`    |
| `BACKGROUND_WORKER_DISABLED`    | Set to `true` to serve pages without refreshing feeds or writing leads.                                    | `false` |
| `LOG_LEVEL`                     | `trace`, `debug`, `info`, `warn`, `error` or `fatal`. `debug` logs memory usage after each background job. | `info`  |
| `FETCH_DENIED_NETWORKS`         | Networks feeds and articles are never fetched from. See [Denied networks](#denied-networks).               |         |

Feeds are refreshed, articles scraped, and leads written by a background
worker inside the application process. No external cron job is needed.

#### Denied networks

Readers choose the URLs the server fetches: feed links, OPML entries, and the
article links inside those feeds. So that a Reader can't make the server reach
your local network or a cloud metadata endpoint, every such fetch is refused
when the address its host resolves to lies in a denied network. Redirects are
checked hop by hop, and the connection goes to the address that was checked.

Adding or editing a feed with a refused link fails with a message on the link
field, and an OPML import skips refused entries and lists them. A refresh or
scrape that is refused fails and is logged with the reason.

`FETCH_DENIED_NETWORKS` sets the denied networks as comma-separated CIDRs; a
bare address stands for that one address. The value replaces the default as a
whole, so to open one subnet inside a default range, copy the default and split
that range by hand. Unset or empty means the default, and `none` denies
nothing. An entry that doesn't parse stops the application at startup. IPv4-mapped
IPv6 addresses (`::ffff:10.0.0.1`) are checked as the IPv4 address they map to.

The default denies every address that isn't public unicast:

```text
0.0.0.0/8,10.0.0.0/8,100.64.0.0/10,127.0.0.0/8,169.254.0.0/16,172.16.0.0/12,192.0.0.0/24,192.0.2.0/24,192.88.99.0/24,192.168.0.0/16,198.18.0.0/15,198.51.100.0/24,203.0.113.0/24,224.0.0.0/4,240.0.0.0/4,::/128,::1/128,64:ff9b:1::/48,100::/64,2001::/32,2001:db8::/32,2002::/16,fc00::/7,fe80::/10,fec0::/10,ff00::/8
```

These fetches connect directly and ignore `HTTP_PROXY` and `HTTPS_PROXY`, so
the address checked is the one connected to. The URLs you configure yourself,
for the AI provider, speech and single sign-on, are not checked.

### AI Providers

One provider must be configured.

| Environment Variable         | Description                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AI_REASONING_EFFORT`        | How much the model reasons before answering: `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. Defaults to `provider-default`, which leaves it to the provider. |
| `AZURE_OPENAI_API_KEY`       | Azure OpenAI API key.                                                                                                                                                       |
| `AZURE_OPENAI_MODEL`         | Azure OpenAI model name.                                                                                                                                                    |
| `AZURE_OPENAI_RESOURCE_NAME` | Azure OpenAI resource name.                                                                                                                                                 |
| `ANTHROPIC_API_KEY`          | Anthropic API key.                                                                                                                                                          |
| `ANTHROPIC_MODEL`            | Anthropic model name.                                                                                                                                                       |
| `OPENAI_BASE_URL`            | Optional base URL for OpenAI-compatible API. Defaults to `https://api.openai.com/v1` if not set.                                                                            |
| `OPENAI_API`                 | API used with the OpenAI provider: `responses` or `chat` (Chat Completions). Defaults to `chat` with `OPENAI_BASE_URL` set and to `responses` without it.                   |
| `OPENAI_API_KEY`             | API key for OpenAI or OpenAI-compatible provider.                                                                                                                           |
| `OPENAI_MODEL`               | Model name for OpenAI or OpenAI-compatible provider.                                                                                                                        |

For OpenAI and Azure OpenAI, setting a level also tells the AI SDK to treat the
model as a reasoning model, so the level is sent even when the SDK does not
recognize the model or deployment name, and the system prompt is sent with the
`developer` role. Choose a level your model supports: depending on the provider
and model, an unsupported level is replaced by the nearest supported one,
dropped with a warning, or rejected by the API. A model that cannot reason at
all may reject any level other than `provider-default`.

Set `OPENAI_API=responses` for GPT-6 models behind Azure OpenAI or Amazon
Bedrock, reached through `OPENAI_BASE_URL`, that reject tools combined with
reasoning over Chat Completions. It has no effect on the `AZURE_OPENAI_*`
provider. `chat` stays the default for a custom base URL because some
OpenAI-compatible gateways don't implement the Responses API.

### Text-to-Speech

Optional. Chat answers, text summaries included, are read aloud by an
OpenAI-compatible speech API when it is configured for the language of the
chat's article, or for English in a chat opened without one, and by the
browser's own voices otherwise. Either way they are read as English, even when
the article is in another language
([#868](https://github.com/marcusleg/briefing-officer/issues/868)). The service
is used only when both `OPENAI_TTS_MODEL` and `OPENAI_TTS_VOICE` are set. In
browsers that support Media Source Extensions, such as Firefox and Chrome, its
speech keeps playing while the phone's screen is off or another app is open;
the browser's own voices usually stop there.

| Environment Variable   | Description                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `OPENAI_TTS_BASE_URL`  | Optional base URL for an OpenAI-compatible speech API. Defaults to `https://api.openai.com/v1`.           |
| `OPENAI_TTS_API_KEY`   | Optional API key for the speech API; local services often run without one.                                |
| `OPENAI_TTS_MODEL`     | Speech model name, e.g. `gpt-4o-mini-tts`.                                                                |
| `OPENAI_TTS_VOICE`     | Voice name, e.g. `alloy`.                                                                                 |
| `OPENAI_TTS_LANGUAGES` | Comma-separated ISO 639-1 codes of the languages the voice reads, e.g. `en,de`. Defaults to `en`. |

### Speech-to-Text

Optional. With an OpenAI-compatible transcription API configured, the chat page
offers Voice Mode: the reader speaks a question, hears the answer read aloud, and
speaks the next one, hands-free. Voice Mode is offered only when
`OPENAI_STT_MODEL` is set. The recordings go to the service and are neither
stored nor logged. The service must accept a request without a language and
detect it.

A pause of about 0.7 seconds ends a question and sends it.

Each answer is read in the language its question was spoken in: by the speech
API when `OPENAI_TTS_LANGUAGES` lists that language, otherwise by the browser's
own voices for it. The language is the one the transcription service reports;
when it reports none, the language model determines it from the transcript, at
the cost of one extra model call per question, made while the answer is being
written. A language that cannot be determined is read as English.

Spoken answers reason at most at `low` effort, so they start sooner. This
applies only when `AI_REASONING_EFFORT` sets a higher level: with
`provider-default`, the provider's own level applies to them too.

| Environment Variable  | Description                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `OPENAI_STT_BASE_URL` | Optional base URL for an OpenAI-compatible transcription API. Defaults to `https://api.openai.com/v1`.       |
| `OPENAI_STT_API_KEY`  | Optional API key for the transcription API; local services often run without one.                            |
| `OPENAI_STT_MODEL`    | Transcription model name, e.g. `whisper-1`.                                                                  |

### Authentication

| Environment Variable               | Description                                  | Default          |
| ---------------------------------- | -------------------------------------------- | ---------------- |
| `AUTH_SECRET`                      | Secret value used for encryption and hashing |                  |
| `AUTH_SELF_REGISTRATION_ENABLED`   | Allow anyone to create a new account         | `false`          |
| `BASE_URL`                         | Base URL of Briefing Officer.                |                  |
| `AUTH_GENERIC_OAUTH_ENABLE`        | Enable generic OAuth provider                | `false`          |
| `AUTH_GENERIC_OAUTH_PROVIDER_NAME` | OAuth provider name                          | `Single Sign-On` |
| `AUTH_GENERIC_OAUTH_CLIENT_ID`     | OAuth client ID                              |                  |
| `AUTH_GENERIC_OAUTH_CLIENT_SECRET` | OAuth client secret                          |                  |
| `AUTH_GENERIC_OAUTH_DISCOVERY_URL` | OAuth discovery URL                          |                  |
| `AUTH_GENERIC_OAUTH_PKCE_ENABLED`  | Enable PKCE for OAuth flow                   | `false`          |

When registering Briefing Officer with your OAuth/OIDC provider, use
`<BASE_URL>/api/auth/callback/generic` as the redirect URI.
