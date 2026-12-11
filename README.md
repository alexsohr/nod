# alexsohr/nod — fork mirror

This fork mirrors every branch and tag of [n8n-io/nod](https://github.com/n8n-io/nod) nightly
(`.github/workflows/mirror-upstream.yml`). `main` is an exact copy of upstream `main`.

This `fork-sync` branch is the default branch only so the scheduled workflow can live here.
Put your own work on branches whose names don't exist upstream (e.g. `alex/...`); upstream-named
branches are force-overwritten every night.
