<div align="center">
    <br>
    <a href="https://getconduit.dev" target="_blank"><img src="https://getconduit.dev/conduitLogo.svg" height="80px" alt="logo"/></a>
    <br/>
    <h3>The only Backend you'll ever need.</h3>
</div>

# Conduit CLI

Conduit's CLI is a multipurpose tool that's meant to facilitate your development experience and speed up your work
regardless of whether you're deploying a Conduit instance for your project, developing custom modules or even
contributing to the upstream project in your spare time.

If you treat it right, it's gonna deploy local instances of Conduit for you, provide API client library generation for
your frontend team, generate some TypeScript code for your custom modules and even handle your laundry... nah, wait I
thought we were not actually releasing this one until the next release, right?

Anyway, point is, if you're already using Conduit for your projects or 
simply intend to give it a ride for the first time, you're most likely going to want to use this.

## Requirements

While the use of Docker is not required for every single piece of functionality provided, for most typical use cases
you're going to [need Docker installed](https://docs.docker.com/get-docker) and configured so that your user is capable
of utilizing it without superuser privileges.<br />
For Linux users, this usually means adding your user to the `docker` group.

You're also going to need some form of support for [docker compose](https://docs.docker.com/compose/install/).<br />
Conduit's CLI supports both v2 and v1. The former comes pre-installed with the latest versions of Docker Desktop.

[![oclif](https://img.shields.io/badge/cli-oclif-brightgreen.svg?style=for-the-badge)](https://oclif.io)
![npm (scoped)](https://img.shields.io/npm/v/@conduitplatform/cli?style=for-the-badge)

[//]: # ([![Version]&#40;https://img.shields.io/npm/v/conduit-cli.svg&#41;]&#40;https://npmjs.org/package/conduit-cli&#41;)

[//]: # ([![Downloads/week]&#40;https://img.shields.io/npm/dw/conduit-cli.svg&#41;]&#40;https://npmjs.org/package/@conduitplatform/cli&#41;)

[//]: # ([![License]&#40;https://img.shields.io/npm/l/conduit-cli.svg&#41;]&#40;https://github.com/ConduitPlatform/CLI/blob/main/package.json&#41;)

<!-- toc -->
* [Conduit CLI](#conduit-cli)
* [Limitations](#limitations)
* [Local Deployments](#local-deployments)
* [State Files](#state-files)
* [Usage](#usage)
* [Commands](#commands)
* [Roadmap](#roadmap)
<!-- tocstop -->

# Limitations

While the CLI is capable of bootstrapping any Conduit release, including legacy ones,
 `generateSchema` and `generateClient` commands currently require that you target >= v0.14.5.

# Local Deployments
`conduit deploy setup` deploys the latest stable version. Prereleases need `--target`.

Conduit 0.17 has no default secrets, so the CLI generates them. They are stored in `secrets.json` in the `deploy`
folder of the CLI's configuration directory (`~/.config/@conduitplatform/cli` on Linux), next to the file of your
deployment, and only you can read them. `CORE_MASTER_KEY` is the master key of the admin API. The secrets are kept until
you wipe the data with `conduit deploy rm --wipe-data`. The first password of the `admin` user is printed by
`docker logs conduit`.

A deployment of 0.16 cannot be updated to 0.17 automatically, because the new database images cannot open its data.
See the [upgrade steps](https://github.com/ConduitPlatform/Conduit/tree/main/deploy/docker#upgrading-from-016). Newer
releases of 0.16 need `--target`, for example `conduit deploy update --target v0.16.36`. Update the CLI before you run
`conduit deploy update`: version 0.0.15 and older remove a deployment of 0.16 before they fail to set up 0.17.

# State Files
`conduit state pull` writes what your app defines on a server to JSON files, and `conduit state diff` compares these files
with a server, for example another environment. Both only read from the server, and need Conduit 0.17 or newer.

```sh
export CONDUIT_URL=https://admin.example.com # or --url, the address of the admin API
export CONDUIT_TOKEN=cdt_...                 # an admin API token
conduit state pull                           # writes into ./conduit, or --dir
conduit state diff --exit-code
```

| Folder        | Content                                                                                   |
|---------------|-------------------------------------------------------------------------------------------|
| `schemas/`    | Schemas owned by `database` (created through the admin API or panel), with CMS on or off   |
| `extensions/` | Fields that the admin API added to any schema, also to one of a module                     |
| `endpoints/`  | Custom endpoints                                                                           |

Schemas of modules (yours or Conduit's) and the extensions they add are not included, as the code of the module declares
them. Settings and secrets are not included. Ids, dates and derived values are left out, and schemas are referred to by
name. Values that you wrote into a query or an assignment are kept as they are, even if they are ids of one environment.

Vector indexes that were added to an existing schema (`/database/schemas/:id/vector-indexes`) are not part of the schema
on the server, so `pull` does not include them and `diff` does not compare them. Vector indexes declared in the model
options of a schema are included.

`pull` keeps files of objects that the server does not have, and lists them. It stops without writing if a name cannot be
a file name, or if two names differ only by letter case. `diff` exits with 0, or with 1 if `--exit-code` is set and there
are differences. Errors exit with 2. These commands connect to the server directly: they do not use `HTTPS_PROXY`.

# Usage
<!-- usage -->
```sh-session
$ npm install -g @conduitplatform/cli
$ conduit COMMAND
running command...
$ conduit (--version|-v)
@conduitplatform/cli/0.0.15 linux-x64 node-v24.24.0
$ conduit --help [COMMAND]
USAGE
  $ conduit COMMAND
...
```
<!-- usagestop -->

# Commands
<!-- commands -->
* [`conduit cli update`](#conduit-cli-update)
* [`conduit deploy rm`](#conduit-deploy-rm)
* [`conduit deploy setup`](#conduit-deploy-setup)
* [`conduit deploy start`](#conduit-deploy-start)
* [`conduit deploy stop`](#conduit-deploy-stop)
* [`conduit deploy update`](#conduit-deploy-update)
* [`conduit generateClient graphql`](#conduit-generateclient-graphql)
* [`conduit generateClient rest`](#conduit-generateclient-rest)
* [`conduit generateSchema [PATH]`](#conduit-generateschema-path)
* [`conduit help [COMMAND]`](#conduit-help-command)
* [`conduit init`](#conduit-init)
* [`conduit state diff`](#conduit-state-diff)
* [`conduit state pull`](#conduit-state-pull)

## `conduit cli update`

Update your CLI

```
USAGE
  $ conduit cli update

DESCRIPTION
  Update your CLI
```

## `conduit deploy rm`

Remove your local Conduit deployment

```
USAGE
  $ conduit deploy rm [--wipe-data] [--defaults]

FLAGS
  --defaults   Select default values
  --wipe-data  Wipe data volumes

DESCRIPTION
  Remove your local Conduit deployment
```

## `conduit deploy setup`

Bootstrap a local Conduit deployment

```
USAGE
  $ conduit deploy setup [--config] [--target <value>]

FLAGS
  --config          Enable manual deployment configuration
  --target=<value>  Specify target tag, required for prereleases (e.g. v0.17.0-alpha.14)

DESCRIPTION
  Bootstrap a local Conduit deployment
```

## `conduit deploy start`

Bring up your local Conduit deployment

```
USAGE
  $ conduit deploy start

DESCRIPTION
  Bring up your local Conduit deployment
```

## `conduit deploy stop`

Bring down your local Conduit deployment

```
USAGE
  $ conduit deploy stop

DESCRIPTION
  Bring down your local Conduit deployment
```

## `conduit deploy update`

Update your local Conduit deployment

```
USAGE
  $ conduit deploy update [--config] [--target <value>]

FLAGS
  --config          Enable manual deployment configuration
  --target=<value>  Specify target tag, required for prereleases (e.g. v0.17.0-alpha.14)

DESCRIPTION
  Update your local Conduit deployment
```

## `conduit generateClient graphql`

Generate client libraries for your Conduit GraphQL APIs

```
USAGE
  $ conduit generateClient graphql [-t <value>] [-p <value>]

FLAGS
  -p, --output-path=<value>  Path to store archived library in
  -t, --client-type=<value>  The client type to generate a library for

DESCRIPTION
  Generate client libraries for your Conduit GraphQL APIs
```

## `conduit generateClient rest`

Generate client libraries for your Conduit REST APIs

```
USAGE
  $ conduit generateClient rest [-t <value>] [-p <value>]

FLAGS
  -p, --output-path=<value>  Path to store archived library in
  -t, --client-type=<value>  The client type to generate a library for

DESCRIPTION
  Generate client libraries for your Conduit REST APIs
```

## `conduit generateSchema [PATH]`

Generate Schema TS files for registered Conduit schemas

```
USAGE
  $ conduit generateSchema [PATH]

DESCRIPTION
  Generate Schema TS files for registered Conduit schemas

EXAMPLES
  $ conduit generate-schema
  ...
  Generating schemas
```

_See code: [src/commands/generateSchema.ts](https://github.com/ConduitPlatform/CLI/blob/v0.0.15/src/commands/generateSchema.ts)_

## `conduit help [COMMAND]`

Display help for conduit.

```
USAGE
  $ conduit help [COMMAND] [-n]

ARGUMENTS
  COMMAND  Command to show help for.

FLAGS
  -n, --nested-commands  Include all nested commands in the output.

DESCRIPTION
  Display help for conduit.
```

_See code: [@oclif/plugin-help](https://github.com/oclif/plugin-help/blob/v5.1.12/src/commands/help.ts)_

## `conduit init`

Initialize the CLI to communicate with Conduit

```
USAGE
  $ conduit init [-r]

FLAGS
  -r, --relogin  Reuses API urls and master key from existing configuration

DESCRIPTION
  Initialize the CLI to communicate with Conduit

EXAMPLES
  $ conduit init
  ...
  Attempting login
  Login Successful!
```

_See code: [src/commands/init.ts](https://github.com/ConduitPlatform/CLI/blob/v0.0.15/src/commands/init.ts)_

## `conduit state diff`

Compare the state files with a server

```
USAGE
  $ conduit state diff [--url <value>] [--dir <value>] [--json] [--exit-code]

FLAGS
  --dir=<value>  [default: conduit] Directory of the state files
  --exit-code    Exit with 1 if there are differences
  --json         Print the differences as JSON
  --url=<value>  Address of the admin API, instead of CONDUIT_URL

DESCRIPTION
  Compare the state files with a server

  Reads the admin API token from CONDUIT_TOKEN. Nothing is changed on the server or in the files.

  With --exit-code, exits with 1 if there are differences. Errors exit with 2.

EXAMPLES
  $ conduit state diff --url https://admin.example.com --exit-code
```

## `conduit state pull`

Write the CMS schemas, schema extensions and custom endpoints of a server to files

```
USAGE
  $ conduit state pull [--url <value>] [--dir <value>]

FLAGS
  --dir=<value>  [default: conduit] Directory of the state files
  --url=<value>  Address of the admin API, instead of CONDUIT_URL

DESCRIPTION
  Write the CMS schemas, schema extensions and custom endpoints of a server to files

  Reads the admin API token from CONDUIT_TOKEN. Nothing is changed on the server, and no file is deleted.

EXAMPLES
  $ CONDUIT_TOKEN=cdt_... conduit state pull --url https://admin.example.com
```
<!-- commandsstop -->

# Roadmap
* Support more operations (ex. boilerplate code generation)
* Change generator functions to use a proper engine
* Support more languages for code generation
