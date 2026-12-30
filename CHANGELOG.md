# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

### [0.0.16](https://github.com/ConduitPlatform/CLI/compare/v0.0.15...v0.0.16) (2026-12-30)


### Features

* **deploy:** support Conduit 0.17 and keep data in updates ([#43](https://github.com/ConduitPlatform/CLI/issues/43)) ([922be58](https://github.com/ConduitPlatform/CLI/commit/922be588d86523e727fe53ce35854f12a536b8e6))


### Bug Fixes

* **cli:** keep commands running when the update check fails ([#43](https://github.com/ConduitPlatform/CLI/issues/43)) ([922be58](https://github.com/ConduitPlatform/CLI/commit/922be588d86523e727fe53ce35854f12a536b8e6))

### [0.0.15](https://github.com/ConduitPlatform/CLI/compare/v0.0.14...v0.0.15) (2023-01-27)


### Bug Fixes

* semantic version sorting ([183ff25](https://github.com/ConduitPlatform/CLI/commit/183ff25d0e3dcda0e4bf7a91462cdf2f316c1ad9))

### [0.0.14](https://github.com/ConduitPlatform/CLI/compare/v0.0.13...v0.0.14) (2022-12-04)


### Features

* **cli:** available update hints ([#40](https://github.com/ConduitPlatform/CLI/issues/40)) ([2f5dba7](https://github.com/ConduitPlatform/CLI/commit/2f5dba7e4433dfa95a8e31a3f04f51e70e8beb5b))
* **cli:** update command ([#37](https://github.com/ConduitPlatform/CLI/issues/37)) ([3ad332b](https://github.com/ConduitPlatform/CLI/commit/3ad332bb0878995fbc4e52bf55685c0a10a96805))
* **deploy:** ui improvements ([#38](https://github.com/ConduitPlatform/CLI/issues/38)) ([edef577](https://github.com/ConduitPlatform/CLI/commit/edef577d8f257ec814087e82ca9996e3a8ac3063))

### [0.0.13](https://github.com/ConduitPlatform/CLI/compare/v0.0.12...v0.0.13) (2022-11-28)


### Features

* **deploy:** docker availability checks, daemon autostart ([#36](https://github.com/ConduitPlatform/CLI/issues/36)) ([e2f53ed](https://github.com/ConduitPlatform/CLI/commit/e2f53ed89cb2f2ff810c9332277c92cab15ec46d))


### Bug Fixes

* **deploy:** persistent volumes across conduit versions ([#34](https://github.com/ConduitPlatform/CLI/issues/34)) ([83aff02](https://github.com/ConduitPlatform/CLI/commit/83aff0201a7a7699edb717fde52ae2381c8a9e77))
* **deploy:** unsuccessful setup/update actions updating deployment configuration files ([#35](https://github.com/ConduitPlatform/CLI/issues/35)) ([ccf502f](https://github.com/ConduitPlatform/CLI/commit/ccf502f85068939b0ee08f6a5fb19e77a3a77729))

### [0.0.12](https://github.com/ConduitPlatform/CLI/compare/v0.0.11...v0.0.12) (2022-11-13)


### Bug Fixes

* **deploy:** deploymentIsRunning() ([#33](https://github.com/ConduitPlatform/CLI/issues/33)) ([f3df3a4](https://github.com/ConduitPlatform/CLI/commit/f3df3a430cadf1ef2eeae87594bc8008bdc80508))
* **deploy:** update failing on ui-only updates, windows docker detection ([#29](https://github.com/ConduitPlatform/CLI/issues/29)) ([6b97926](https://github.com/ConduitPlatform/CLI/commit/6b979263b89ff7b08bb7ba82a40ee3eb3d1afa80))

### [0.0.11](https://github.com/ConduitPlatform/CLI/compare/v0.0.10...v0.0.11) (2022-10-10)


### Features

* **deploy:** conduit v0.15 support ([#28](https://github.com/ConduitPlatform/CLI/issues/28)) ([a841510](https://github.com/ConduitPlatform/CLI/commit/a841510eec211008ca769326cdb08db5a49ac0dd))

### [0.0.10](https://github.com/ConduitPlatform/CLI/compare/v0.0.9...v0.0.10) (2022-09-27)

### [0.0.9](https://github.com/ConduitPlatform/CLI/compare/v0.0.8...v0.0.9) (2022-09-09)

### [0.0.8](https://github.com/ConduitPlatform/CLI/compare/v0.0.7...v0.0.8) (2022-09-09)


### Features

* **generateClient:** GraphQL Admin Client Generation and overall fixes ([#26](https://github.com/ConduitPlatform/CLI/issues/26)) ([3eadc7e](https://github.com/ConduitPlatform/CLI/commit/3eadc7e43229f3c8e107ae957b43b73db664e2ee))

### [0.0.7](https://github.com/ConduitPlatform/CLI/compare/v0.0.6...v0.0.7) (2022-07-25)


### Features

* **deploy:** setup workaround for outdated tags in latest major ([#25](https://github.com/ConduitPlatform/CLI/issues/25)) ([59355b6](https://github.com/ConduitPlatform/CLI/commit/59355b642f015d71096a857ee7c762521418faca))


### Bug Fixes

* **deploy:** listLocalDeployments failing while running=true ([#23](https://github.com/ConduitPlatform/CLI/issues/23)) ([28d17d1](https://github.com/ConduitPlatform/CLI/commit/28d17d1ce9764845176d8466e812b83ae70b30e3))

### [0.0.6](https://github.com/ConduitPlatform/CLI/compare/v0.0.5...v0.0.6) (2022-07-18)


### Bug Fixes

* broken named imports ([#22](https://github.com/ConduitPlatform/CLI/issues/22)) ([8003b39](https://github.com/ConduitPlatform/CLI/commit/8003b3959ecd28ba7e30d1cc6b1a3b116693592a))

### [0.0.5](https://github.com/ConduitPlatform/CLI/compare/v0.0.4...v0.0.5) (2022-07-17)


### Bug Fixes

* commands with topics have inaccurate descriptions ([#21](https://github.com/ConduitPlatform/CLI/issues/21)) ([1c91bab](https://github.com/ConduitPlatform/CLI/commit/1c91bab07f211288900c94b3a4d51094444ac50f))
* **deploy:** attempting to pull compose files from branch for latest releases ([#20](https://github.com/ConduitPlatform/CLI/issues/20)) ([8958090](https://github.com/ConduitPlatform/CLI/commit/8958090e603454831045c5cddf8cb171a51da72c))

### [0.0.4](https://github.com/ConduitPlatform/CLI/compare/v0.0.3...v0.0.4) (2022-07-15)


### Features

* deploy command based on docker-compose ([#19](https://github.com/ConduitPlatform/CLI/issues/19)) ([e86d8dc](https://github.com/ConduitPlatform/CLI/commit/e86d8dc3d8baa84965c60d32d18eba9e778c478a))

### [0.0.4](https://github.com/ConduitPlatform/CLI/compare/v0.0.3...v0.0.4) (2022-07-15)


### Features

* deploy command based on docker-compose ([#19](https://github.com/ConduitPlatform/CLI/issues/19)) ([e86d8dc](https://github.com/ConduitPlatform/CLI/commit/e86d8dc3d8baa84965c60d32d18eba9e778c478a))
