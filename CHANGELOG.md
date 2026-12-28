# Changelog

## [0.4.0](https://github.com/anh-trinh/certqr/compare/v0.3.0...v0.4.0) (2026-12-28)


### Added

* **api:** add http api with jwt authorizer ([#92](https://github.com/anh-trinh/certqr/issues/92)) ([528f778](https://github.com/anh-trinh/certqr/commit/528f77894e6b2aea67e1b3e5a637ffc3bfb96d31)), closes [#37](https://github.com/anh-trinh/certqr/issues/37)
* **classes:** add classes with pasted student list ([#114](https://github.com/anh-trinh/certqr/issues/114)) ([7ce34ed](https://github.com/anh-trinh/certqr/commit/7ce34ed5f32a6d1b8dba40b9e1ae82bd3d05d90e)), closes [#48](https://github.com/anh-trinh/certqr/issues/48)
* **classes:** confirm scratch projects by eye ([#119](https://github.com/anh-trinh/certqr/issues/119)) ([43e27fc](https://github.com/anh-trinh/certqr/commit/43e27fcf0c49b106a49a242644c72c7a543fa5a5)), closes [#49](https://github.com/anh-trinh/certqr/issues/49)
* **classes:** keep project titles and save the good lines ([#115](https://github.com/anh-trinh/certqr/issues/115)) ([255f7c9](https://github.com/anh-trinh/certqr/commit/255f7c934c1b6762314626db5fa38621bf97bc60)), closes [#48](https://github.com/anh-trinh/certqr/issues/48)
* **issue:** issue certificates through a queued job ([#121](https://github.com/anh-trinh/certqr/issues/121)) ([6676eb2](https://github.com/anh-trinh/certqr/commit/6676eb2d77ded3135c062cda6e7bcf2df0d4a923)), closes [#50](https://github.com/anh-trinh/certqr/issues/50)
* **render:** add isolated chromium render worker ([#106](https://github.com/anh-trinh/certqr/issues/106)) ([cf651e6](https://github.com/anh-trinh/certqr/commit/cf651e64b2c0842559139e6e14bbfa4d5cfeadec)), closes [#44](https://github.com/anh-trinh/certqr/issues/44)
* **templates:** add versioned templates and library ([#103](https://github.com/anh-trinh/certqr/issues/103)) ([2464cd9](https://github.com/anh-trinh/certqr/commit/2464cd99e58b83ceefc74d74ea739e04801c08e2)), closes [#42](https://github.com/anh-trinh/certqr/issues/42)
* **templates:** sanitise and check template html ([#104](https://github.com/anh-trinh/certqr/issues/104)) ([2901f08](https://github.com/anh-trinh/certqr/commit/2901f089126e9212f11ce082c96a9939b76af55c)), closes [#43](https://github.com/anh-trinh/certqr/issues/43)
* **web:** add ai prompt builder for templates ([#111](https://github.com/anh-trinh/certqr/issues/111)) ([c477d87](https://github.com/anh-trinh/certqr/commit/c477d879c64b0ca4cce0dd13aa42901dac1d874c)), closes [#46](https://github.com/anh-trinh/certqr/issues/46)
* **web:** add workspace and member pages ([#97](https://github.com/anh-trinh/certqr/issues/97)) ([7d3d94e](https://github.com/anh-trinh/certqr/commit/7d3d94ed408d143207b23637a63f2b94cb4f1e7d)), closes [#40](https://github.com/anh-trinh/certqr/issues/40)
* **web:** preview templates safely ([#108](https://github.com/anh-trinh/certqr/issues/108)) ([81693c9](https://github.com/anh-trinh/certqr/commit/81693c9daefff1d027198b793014860a99ce6c2b)), closes [#45](https://github.com/anh-trinh/certqr/issues/45)
* **web:** serve spa from cloudfront with sign-in ([#90](https://github.com/anh-trinh/certqr/issues/90)) ([30d6554](https://github.com/anh-trinh/certqr/commit/30d655455b2f6aecc7bd044435ef37ef2a76f392)), closes [#84](https://github.com/anh-trinh/certqr/issues/84)
* **workspaces:** add workspaces with role policy ([#93](https://github.com/anh-trinh/certqr/issues/93)) ([0d1e3a8](https://github.com/anh-trinh/certqr/commit/0d1e3a8150611a6f22de8afdb3617e4c3f41b488)), closes [#38](https://github.com/anh-trinh/certqr/issues/38)
* **workspaces:** invite members by email ([#94](https://github.com/anh-trinh/certqr/issues/94)) ([80e2b36](https://github.com/anh-trinh/certqr/commit/80e2b3628f04e1433cff7a640bd6b7b5184404b5)), closes [#39](https://github.com/anh-trinh/certqr/issues/39)


### Fixed

* **infra:** drop key conditions from the dynamodb endpoint policy ([#123](https://github.com/anh-trinh/certqr/issues/123)) ([166f41c](https://github.com/anh-trinh/certqr/commit/166f41c008f9eccb2699e60a3abef0b3a4588c89)), closes [#50](https://github.com/anh-trinh/certqr/issues/50)
* keep the invite copy message from being wiped ([#102](https://github.com/anh-trinh/certqr/issues/102)) ([b6f3ba8](https://github.com/anh-trinh/certqr/commit/b6f3ba8c9c46ef24f3d1a6b9eb2abbc8527c2c2a))
* **render:** keep the page when refusing a request ([#122](https://github.com/anh-trinh/certqr/issues/122)) ([f3a954a](https://github.com/anh-trinh/certqr/commit/f3a954ab2114bb51932364c9d74457cedbd9935d)), closes [#44](https://github.com/anh-trinh/certqr/issues/44)

## [0.3.0](https://github.com/anh-trinh/certqr/compare/v0.2.0...v0.3.0) (2026-12-08)


### Added

* **auth:** add cognito user pool with google sign-in ([#89](https://github.com/anh-trinh/certqr/issues/89)) ([d93fc22](https://github.com/anh-trinh/certqr/commit/d93fc225d1f16413a83d92f89cf88acc4e4b7b5e)), closes [#36](https://github.com/anh-trinh/certqr/issues/36)
* **infra:** add data stack and deploy to dev ([#28](https://github.com/anh-trinh/certqr/issues/28)) ([0bde864](https://github.com/anh-trinh/certqr/commit/0bde8644916e072be76541a56f763c62eb800f58)), closes [#9](https://github.com/anh-trinh/certqr/issues/9)


### Fixed

* **infra:** trust only oidc subjects with immutable ids ([#30](https://github.com/anh-trinh/certqr/issues/30)) ([4256379](https://github.com/anh-trinh/certqr/commit/4256379f99613f90ee8d9a756b240e78bede1493)), closes [#8](https://github.com/anh-trinh/certqr/issues/8)

## [0.2.0](https://github.com/anh-trinh/certqr/compare/v0.1.0...v0.2.0) (2026-12-07)


### Added

* **infra:** add AWS foundation stack and GitHub OIDC role ([#26](https://github.com/anh-trinh/certqr/issues/26)) ([373300b](https://github.com/anh-trinh/certqr/commit/373300bcc2a94c7b5c8635449bf0ff89c0357a7b)), closes [#8](https://github.com/anh-trinh/certqr/issues/8)

## 0.1.0 (2026-12-07)


### Added

* **certificates:** add public display name rule ([dd3951a](https://github.com/anh-trinh/certqr/commit/dd3951aa71c4fd4a6edf65eada93abdb799bc9f4))


### Fixed

* **claude:** keep the format hook at exit 0 without Prettier ([db53621](https://github.com/anh-trinh/certqr/commit/db5362151f482f8da578fbfacbf86046e377e6d8)), closes [#4](https://github.com/anh-trinh/certqr/issues/4)
