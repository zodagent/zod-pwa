import { govern, registry } from '../capability/bridge.js'
import { declarationOf } from '../capability/declared.js'
import { browserApproval, browserTools } from './browser.js'

const optionsFor = (tool) => {
  const said = (args) => browserApproval(tool.name, args)
  return {
    risk: declarationOf(tool).risk,
    id: `browser.${tool.name.slice(8)}`,
    legacy: true,
    untrusted: true,
    confirm: said,
    plan: (args) => ({ would: said(args) || `use ${tool.name}` }),
    run: (args, ctx) => tool.execute(args, ctx.api, ctx.context),
  }
}

export const governedBrowser = () => browserTools().map((tool) => govern(tool, optionsFor(tool), registry))

governedBrowser()
