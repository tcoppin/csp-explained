<!-- Thanks! See CONTRIBUTING.md. Delete what doesn't apply. -->

## What and why

## Licence of this contribution (required)

<!-- Read CONTRIBUTOR-TERMS.md, then put an x in the box, without changing its text: CI checks it. -->

- [ ] I have read and accept the [contributor terms](https://github.com/tcoppin/csp-explained/blob/main/CONTRIBUTOR-TERMS.md), version 1, for this whole pull request. I license my changes under **MIT** (CC BY 4.0 in `catalogue/`), **including those to the site, which is published under FSL-1.1-MIT**. They can be used in paid or closed-source versions, without payment to me. I have the right to do this, with my employer's permission if I need it.

Other authors, or anything that comes from somewhere else (where from, and its licence), or "none":

## Checks

- [ ] The title follows Conventional Commits (`fix(analyzer): …`): it decides the next version.
- [ ] Each commit is signed off (`git commit -s`).
- [ ] `yarn test`, `yarn check`, `yarn build` and `yarn test:e2e` pass.
- [ ] A change to the interface: screenshots on desktop and a phone, in both themes, and its accessibility tests
      (CONTRIBUTING.md › Accessibility).
- [ ] New or changed text is in `en` and `fr` (or left to translate, see `yarn i18n:status fr`).
- [ ] A catalogue change: `yarn catalogue:validate` passes, and `sources` link the vendor's public documentation.
