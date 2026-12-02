# Reader-supplied URLs are checked against a denylist of networks

Readers make the server fetch URLs they control: feed links, OPML entries and
the article links inside feeds. To keep that from reaching the Operator's local
network or cloud metadata endpoints, every such fetch is refused when the
resolved address falls in a denied network. The list defaults to every address
that isn't public unicast, and the Operator replaces it as a whole through
`FETCH_DENIED_NETWORKS`. The Helm chart renders the same list into its
NetworkPolicy, so the application and the network layer never disagree.

## Considered Options

- **A fixed block with an allowlist of exceptions.** It's simpler to open one
  hole, but it can't deny additional public networks, and it would leave the
  chart's NetworkPolicy (already a denylist) shaped differently from the
  application's rule.
- **An on/off switch.** Too coarse: self-hosters typically need one subnet or
  host, not the whole local network.
- **Rules an Administrator edits in the app.** It would need a schema and a
  settings UI, and an Administrator account in a browser could open the
  internal network. The network an instance runs in is the Operator's concern.
- **Hostname rules.** The point is protecting networks, so rules match
  resolved addresses, not names.

## Consequences

Opening one subnet inside a default range means splitting that range by hand,
since there is no exception syntax. An empty value means the default, so a
stray `FETCH_DENIED_NETWORKS=` doesn't turn the guard off; denying nothing
takes the explicit value `none`.
