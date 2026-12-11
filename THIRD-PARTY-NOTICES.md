# Third-party notices

## Unkernel

SparkOS's optional **Unkernel Linux** app loads the Unkernel JavaScript SDK and kernel bundle from the pinned upstream package:

- Project: https://github.com/pithings/unkernel
- Website and Debian image manifest: https://unkernel.dev/
- SDK package: `unkernel@0.3.0-261130-3ef745b`
- Browser module delivery: https://esm.sh/unkernel@0.3.0-261130-3ef745b/web
- Debian 13 image: https://mirror.unkernel.dev/github/pithings/unkernel/releases/download/v0.3.0-261130-3ef745b/debian.erofs

The upstream SDK is MIT-licensed. The bundled Linux kernel is GPL-2.0-only; the published package declares the combined `MIT AND GPL-2.0-only` license. The Debian image contains distribution packages with their own license notices. Those notices remain part of the upstream image and its package metadata.

SparkOS does not relicense Unkernel or the Debian image. Consult the upstream repository's `LICENSE`, `LICENSE-MIT`, and `THIRD-PARTY.md` files for the complete notices and attribution.
