export type GatewayMethod = (payload: unknown) => Promise<unknown>;

export class GatewayMethodRegistry {
  private readonly methods = new Map<string, GatewayMethod>();

  register(name: string, handler: GatewayMethod): void {
    this.methods.set(name, handler);
  }

  get(name: string): GatewayMethod | undefined {
    return this.methods.get(name);
  }
}
