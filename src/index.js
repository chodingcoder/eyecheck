// @ts-check
// Programmatic API:  import { eyecheck } from 'eyecheck'
export { run as eyecheck, run, parseViewports, mergeFindings, VERSION } from './run.js';
export { parseAction, splitActions } from './actions.js';
export { formatText, formatMarkdown } from './report.js';
export { EyecheckError, parseDuration } from './util.js';
