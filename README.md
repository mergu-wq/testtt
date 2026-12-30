# Cimbomlu Döv / Cincon CI workspace

This repository is a private test workspace. It does not modify the upstream Nobody repository.

On every push to main (and on manual dispatch), GitHub Actions:
1. Checks out the public EddizEge/nobody source into a temporary runner.
2. Applies the Cincon overlay from addon/oyun.ts.
3. Runs npm ci, npm run typecheck, and npm run build.
4. Opens the built site in Chromium and checks the six game controls.
5. When the CI Chromium provides WebGPU and the Nobody character reaches its ready phase, activates all six hit controls and checks the hit counter.
6. Uploads the dist build and browser-test report as an Actions artifact.

The browser test reports WebGPU availability separately, because hosted virtual machines may not expose the same GPU backend as a desktop browser.

## GitHub Pages

Live site: https://mergu-wq.github.io/testtt/

The game is built and deployed to GitHub Pages by `.github/workflows/deploy-pages.yml` after changes are pushed to `main`, `fix/**`, or `feature/**` branches. The deployment workflow builds the verified `feature/photorealistic-viewmodel-v2` source with the Cincon overlay and publishes the generated `dist/` directory.
