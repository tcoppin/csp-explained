# Deploy CSP Explained

The site is a static build on AWS: S3 and CloudFront, defined with the CDK in `infra/`. These steps set it up for
your own account and domain; after that, every push to `main` that passes CI is deployed.

1. Create the GitHub repository and set `REPO_URL` in `website/src/config.ts` and `githubRepo` in `infra/cdk.json`. Newer
   repositories need `githubRepo` as GitHub writes it in the deploy token, with IDs (`owner@123/repo@456`): a refused
   deploy shows it as `userName` in the `AssumeRoleWithWebIdentity` event in CloudTrail.
2. Choose the domain: set `SITE_URL` in `website/src/config.ts`. For a custom domain, its Route 53 hosted zone must exist
   (created automatically when the domain is registered with Route 53). Create an ACM certificate in **us-east-1**
   for both `example.com` and `*.example.com` (a wildcard alone doesn't cover the bare domain), then set
   `domainName`, `certificateArn` and `hostedZoneId` in `infra/cdk.json`.
   The stack adds the DNS records and redirects `www.` to the domain.
3. Set up least-privilege deploys (once, with an administrator account). CloudFormation deploys the stack through
   an execution role limited to what this stack creates, and your everyday user can only use CDK's roles:
   - [`infra/iam/cfn-execution-policy.json`](infra/iam/cfn-execution-policy.json): what CloudFormation may create
     (the site bucket, CloudFront, DNS records, `CspExplainedSite-*` roles, the usage and violations Lambdas, their
     log groups, the dashboard and the `CspExplained-*` alarms).
   - [`infra/iam/role-boundary-policy.json`](infra/iam/role-boundary-policy.json): the most any of the stack's roles
     may do (the site bucket, its CloudFront invalidation, their own logs). CloudFormation creates a role, or changes
     its permissions, only with this boundary: a template can't make itself an administrator role.
   - [`infra/iam/deployer-policy.json`](infra/iam/deployer-policy.json): attach it to the IAM user (or group) that
     runs `cdk deploy`. It only allows assuming the `cdk-hnb659fds-*` roles created by `cdk bootstrap`.

   The files contain this site's account, region and hosted zone: replace them with yours. The boundary's name is
   `ROLE_BOUNDARY` in `infra/lib/site-stack.ts`.
   ```sh
   aws iam create-policy --policy-name CspExplainedSiteRoleBoundary \
     --policy-document file://infra/iam/role-boundary-policy.json
   aws iam create-policy --policy-name CspExplainedCfnExecution \
     --policy-document file://infra/iam/cfn-execution-policy.json
   cd infra
   yarn cdk bootstrap --cloudformation-execution-policies arn:aws:iam::ACCOUNT_ID:policy/CspExplainedCfnExecution
   ```
4. Deploy the infrastructure from your machine with the everyday user: `yarn infra:deploy` (add
   `-c githubOidcProviderArn=…` if your account already has the GitHub OIDC provider). CI never deploys the
   infrastructure: run it again after changing `infra/`, **before** pushing site code that depends on it.
   If the stack gains a new kind of resource, extend the execution policy first:
   ```sh
   aws iam create-policy-version --set-as-default \
     --policy-arn arn:aws:iam::ACCOUNT_ID:policy/CspExplainedCfnExecution \
     --policy-document file://infra/iam/cfn-execution-policy.json
   ```
   A policy keeps at most five versions: delete an old one when AWS refuses a new one.
   The usage and violations functions each reserve a few concurrent runs (`COUNTER_CONCURRENCY` in
   `infra/lib/site-stack.ts`): anyone can call them, and past that Lambda turns requests away instead of billing a
   flood. AWS only allows it while 100 stay unreserved: check `aws lambda get-account-settings --query
   AccountLimit.ConcurrentExecutions` shows at least 110 (new accounts often have 10: ask AWS support to raise it).
   If a role needs more, extend the boundary the same way (`CspExplainedSiteRoleBoundary`,
   `infra/iam/role-boundary-policy.json`). On a stack deployed before the boundary (2026-12-15), create the boundary,
   then the execution policy's new version, then deploy: the deploy puts the boundary on the roles that exist.
5. In GitHub, add the repository variables printed as outputs: `AWS_DEPLOY_ROLE_ARN`, `SITE_BUCKET`, `DISTRIBUTION_ID`, plus `AWS_REGION`, and create a `production` environment. In its settings, add yourself as required reviewer,
   untick "Allow administrators to bypass", and limit deployment branches to `main`. The AWS deploy role only
   trusts jobs in that environment, so nothing else can reach AWS.
6. Every push to `main` that passes CI is deployed by `.github/workflows/deploy.yml`, once you approve it
   (the run waits under Actions › Deploy › Review deployments). Pushes that change nothing the site is built
   from (workflows, `infra/`, tests, scripts, Markdown docs, `docs/`) skip the deploy and ask for nothing. The site is
   built in a job that can write nothing; the job you approve only uploads that build, and installs nothing: the
   dependencies' scripts never run next to the AWS credentials, nor next to the token that tags the release. The deploy
   marks the commit it put live with a `deploy/production` status, which the next run compares with; a
   manual run (Actions › Deploy › Run workflow) always deploys. A run you reject, or leave waiting until it times
   out, shows as failed in Actions: nothing was deployed, and the next approved run deploys everything since the
   commit that is live.

## The core package

`.github/workflows/publish-core.yml` runs after CI passes on `main`. When the commits since the last `core-v*` tag call
for a version ([CONTRIBUTING.md](CONTRIBUTING.md#the-packages-versions)), it packs it, checks the packed file on Node 24 and
the oldest version we support, and waits for approval. It then publishes that same file to npm, tags the commit and
creates the GitHub release.

- **No npm token is stored**: npm trusts the workflow (trusted publishing), and adds provenance, which links each version to
  the commit and run that made it.
- **If a run fails**, use "Re-run failed jobs": it keeps the same packed file. If the version is already on npm, it must be
  that very file (same checksum): nothing is published, and only the missing tag or release is created.
  Any other file stops the run.

### Before the first push with this workflow

Create the `npm` environment (repository Settings › Environments) **first**: GitHub creates a missing one without
protection.

- **Required reviewers**: yourself. Leave "Prevent self-review" off if you are the only one.
- **Deployment branches**: `main` only.
- No secrets.

Also make the "Contributor terms" check (`accepted`) required on `main` (Settings › Rules), or it doesn't prevent
merging.

### The first version, by hand

npm's trusted publishing is set up in the settings of a package that already exists, so 0.1.0 was published by
hand, on 2026-12-01 (it has no provenance). The same steps work for any version the workflow can't publish, with an
npm account that has two-factor authentication and an email address that can be public:

1. Wait until the workflow asks for approval. **Don't approve yet.**
2. Download the run's `core-release` artifact into a new folder
   (`gh run download <run id> -n core-release -D <folder>`), and check that
   `echo "sha512-$(openssl dgst -sha512 -binary core.tgz | base64 | tr -d '\n')"` gives the checksum in the run's
   summary.
3. In that folder: `npm login`, `npm publish ./core.tgz --access public --ignore-scripts`, then `npm logout`. Never run
   `npm publish` in the repository: it would pack another file.
4. npm reviews the version first: "Your package is being processed", and "Validating" on npmjs.com, for a few minutes.
   For a new package, it also publishes a `0.0.0-stage` placeholder, tagged `latest` until the review ends.
5. Once `npm view @csp-explained/core@<version> dist.integrity` gives the same checksum, approve the run. It finds the
   same file on npm, and only creates the tag and the release.

### Trusted publishing, from the second version on

A new trusted publisher **expires if it hasn't published within 2 days** (npm's rule, read on 2026-12-01). So set it up when
the next version is waiting for approval, not before:

1. On npmjs.com, in the package's Settings › Trusted Publisher, choose GitHub Actions: owner `tcoppin`, repository
   `csp-explained`, workflow `publish-core.yml`, environment `npm`. **Allow `npm publish`**: it is off by default.
2. Approve the run, and check that the version has provenance on npm.
3. In Settings › Publishing access, choose "Require two-factor authentication and disallow tokens".

Renaming the workflow or the environment stops publishing: create a new trusted publisher with the new names (they
can't be edited).

## The CLI package

`.github/workflows/publish-cli.yml` publishes `@csp-explained/cli` the same way, with its own tags (`cli-v*`). The packages
share one version, and every release publishes them all
([CONTRIBUTING.md](CONTRIBUTING.md#the-packages-versions)). So it runs after "Publish core" has finished on the same
commit:

- **Approve the core first**. The CLI's run starts once the core's has finished, and stops if the core's tag of the same
  version isn't on that commit (a rejected or failed core release): run "Publish core" again, then "Publish CLI".
- The packed CLI depends on exactly the core of its version, and is checked against that core **from npm**, on Node 24
  and the oldest version we support. npm reviews a new version for a few minutes before it serves it, so the run asks
  npm every 30 seconds until it does. After 15 minutes it fails before asking for approval: check the core is on npm,
  then "Re-run failed jobs".
- It uses the same `npm` environment, and `scripts/publish-package.ts`, as the core.

### Its first version, by hand

As for the core: wait until the run asks for approval, download its `cli-release` artifact
(`gh run download <run id> -n cli-release -D <folder>`), check its checksum against the run's summary, and in that
folder run `npm login`, `npm publish ./cli.tgz --access public --ignore-scripts`, then `npm logout`. Once
`npm view @csp-explained/cli@<version> dist.integrity` gives the same checksum, approve the run: it only creates the
tag and the release. Its notes are `docs/releases/cli-v0.2.0.md`: the CLI starts at 0.2.0, the core's version then.

### Trusted publishing, from its second version on

As for the core, when the CLI's second version waits for approval: a trusted publisher on the `@csp-explained/cli`
package, with workflow `publish-cli.yml` and environment `npm`, **`npm publish` allowed**. Then require two-factor
authentication and disallow tokens on the package.

### On GitHub

Make the CI checks `cli (24)` and `cli (22.0.0)` required on `main` (Settings › Rules), next to `core` and
`core-oldest-node`.

## The MCP server package

`.github/workflows/publish-mcp.yml` publishes `@csp-explained/mcp` as the CLI's workflow does, with its own tags
(`mcp-v*`): the same version, after the core and from the same commit, checked against the core from npm. It doesn't
wait for the CLI's. So a release has three runs to approve: the core's first, then the two others in any order.

### Its first version, by hand

0.11.0, with the notes in `docs/releases/mcp-v0.11.0.md`. If the packages reach 0.11.0 without it, change
`FIRST_MCP_VERSION` in `scripts/release.ts`, the name of the notes and their links, and the versions in
`packages/mcp/src/reference.ts`: the release script stops otherwise.

1. Approve the core's 0.11.0, then the CLI's.
2. Publish the server as the CLI's first version was: its `mcp-release` artifact (`mcp.tgz`), its checksum against the
   run's summary, `npm publish ./mcp.tgz --access public --ignore-scripts` in that folder, then approve the run once
   `npm view @csp-explained/mcp@0.11.0 dist.integrity` gives the same checksum.
3. Only then approve the site's deploy: its `/mcp` page says how to install the package.
4. Make the CI checks `mcp (24)` and `mcp (22.0.0)` required on `main`.

### Trusted publishing, from its second version on

As for the CLI, when the second version waits for approval: a trusted publisher on the `@csp-explained/mcp` package,
with workflow `publish-mcp.yml` and environment `npm`, **`npm publish` allowed**. Then require two-factor
authentication and disallow tokens on the package.

### The MCP Registry

`mcpName` in its `package.json`, `com.csp-explained/mcp` (chosen 2026-12-23), is how the registry checks who owns a
package: it must match the name in the `server.json` sent to it. It is in every version from the first one, but the server isn't
listed there: that is a separate decision.

Listing it under the site's name takes a proof that the domain is ours
([the registry's documentation](https://modelcontextprotocol.io/registry/authentication), read 2026-12-23): a key pair, with
its public half in either

- a TXT record on `csp-explained.com` itself, not on a subdomain: `v=MCPv1; k=ed25519; p=<public key>`, or
- the same line served at `https://csp-explained.com/.well-known/mcp-registry-auth`, without a redirect.

Nothing is needed until then. The private key never goes in the repository.
