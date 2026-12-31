declare const momai: any
declare const process: any
declare const __dirname: string
declare const module: any
declare const require: any

declare module 'momai-sdk' {
  export type ToolParameterType =
    | 'string'
    | 'number'
    | 'integer'
    | 'boolean'
    | 'array'
    | 'object'

  export interface ToolParameterSchema {
    type: ToolParameterType
    description?: string
    /** Accepted values for a scalar field. */
    enum?: Array<string | number | boolean>
    /** Item schema when `type` is `array`. */
    items?: ToolParameterSchema
    /** Nested fields when `type` is `object`. */
    properties?: Record<string, ToolParameterSchema>
    /** Nested required fields when `type` is `object`. */
    required?: string[]
    default?: unknown
  }

  export interface ToolParameterObject {
    type: 'object'
    properties?: Record<string, ToolParameterSchema>
    /** Field names the model must always send. */
    required?: string[]
  }

  export type ToolExecutionTarget = 'server' | 'client'
  export type ClientPlatformType = 'desktop' | 'mobile' | 'web' | 'any'

  export type ToolPermissionPolicy = 'allow' | 'ask' | 'deny'

  export interface ToolPermissionRule {
    /**
     * Stable id used by the "allow always" grant; without one the host keys the
     * grant by the rule index, so reordering rules resets remembered grants.
     */
    id?: string
    /** Argument field inspected by the rule (e.g. `command`, `path`). */
    field: string
    /** Regular expression the field value must match to trigger the policy. */
    pattern: string
    /**
     * Regex flags. `g` and `y` are ignored (stateful matching is unsafe for
     * repeated `.test()`); the default is case-insensitive.
     */
    flags?: string
    /** Policy applied when the rule matches (default: 'ask'). */
    policy?: ToolPermissionPolicy
    /** Short reason shown in the approval card. */
    reason?: string
  }

  export interface ToolPermission {
    /** Policy when no rule matches (default: 'allow'). */
    policy?: ToolPermissionPolicy
    /** First-match-wins rules evaluated against the call arguments. */
    rules?: ToolPermissionRule[]
    /**
     * Name of an extension tool the host calls to compute the policy for a call
     * that needs live state (active project, saved rules, composed commands).
     * The hook receives `{ tool, args }` and answers with the JSON instruction
     * `{ policy, ruleId?, reason? }`; it takes precedence over `policy`/`rules`
     * and is never gated itself. Errors fail closed (`ask`).
     */
    policyTool?: string
  }

  export interface ToolDefinition {
    name: string
    description: string
    parameters?: ToolParameterObject
    /**
     * Execution target for this tool:
     * - 'server': runs on the MomAI server/host (default for data, LLM and web skills)
     * - 'client': dispatched via RPC to the connected client (for local OS/device actions)
     */
    target?: ToolExecutionTarget
    /**
     * Required client platform type when target === 'client' (default: 'desktop')
     */
    clientType?: ClientPlatformType
    /**
     * User-approval policy for calls to this tool. `'ask'` pauses the call for an
     * explicit user decision (allow once / allow always / deny); `'deny'`
     * refuses it outright. The object form evaluates `rules` against the call
     * arguments, so doubtful values can ask while safe ones run silently, and
     * can name a `policyTool` when the decision needs live extension state.
     * Absent fails closed to `'ask'`.
     */
    permission?: ToolPermission | ToolPermissionPolicy
    /**
     * UI-only command: callable from the extension's own routes and `/command`
     * endpoint, but hidden from the model and automation catalogs. Pair it with
     * `permission: 'allow'` so non-interactive extension UI calls pass the gate.
     */
    uiOnly?: boolean
  }
}
