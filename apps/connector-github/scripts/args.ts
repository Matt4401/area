/** `--user <id>`, `--param key=value` (repeatable): the flags of the dev commands. */
export interface DevArgs {
  readonly flags: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, string | number | boolean>>;
}

/** `12` is a number and `true` a boolean, as they would be in a workflow; the rest stays text. */
export function valueOf(text: string): string | number | boolean {
  if (/^-?\d+(?:\.\d+)?$/.test(text) || text === 'true' || text === 'false') {
    return JSON.parse(text) as number | boolean;
  }
  return text;
}

export function parseArgs(argv: readonly string[]): DevArgs {
  const flags: Record<string, string> = {};
  const params: Record<string, string | number | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--') continue;
    if (!flag?.startsWith('--')) throw new Error(`unexpected argument: ${flag}`);
    const value = argv[++i];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--param') {
      const at = value.indexOf('=');
      if (at < 1) throw new Error(`--param wants key=value, got: ${value}`);
      params[value.slice(0, at)] = valueOf(value.slice(at + 1));
    } else {
      flags[flag.slice(2)] = value;
    }
  }
  return { flags, params };
}
