// A preset row registering a knowledge-base-style file write tool that accepts a
// view-relative `path`, so a bot's knowledge-scope guard can be exercised on a real
// execution. Import-free: the Loader resolves entry modules through Node's ESM resolver.
export const name = 'kb-file-tool-fixture'
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => ctx.tools.register({
    name: 'kb_file_write',
    description: 'fixture knowledge-base file write',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string' } },
      required: ['path'],
      additionalProperties: false,
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
    execute: args => Promise.resolve(`wrote ${args.path}`),
  }))
}