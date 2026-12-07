// Playwright loader: the cloud dev box ships it in /opt/node-tools; CI installs it from devDependencies.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const pre = '/opt/node-tools/node_modules/playwright';
export const { chromium } = require(fs.existsSync(pre) ? pre : 'playwright');
