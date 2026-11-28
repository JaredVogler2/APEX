export interface DeployConfig {
  connectSrc: string[]
  loopbackConnectSrc?: string[]
  permissions?: Record<string, string>
}
export function connectOrigins(config: DeployConfig): string[]
export function buildCsp(config: DeployConfig, opts?: { forMeta?: boolean }): string
export function buildPermissionsPolicy(config: DeployConfig): string
export function buildVercelConfig(config: DeployConfig): Record<string, unknown>
