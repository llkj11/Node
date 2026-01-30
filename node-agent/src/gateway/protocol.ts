export type GatewayRequest = {
  id: string;
  method: string;
  payload: unknown;
};

export type GatewayResponse = {
  id: string;
  ok: boolean;
  payload?: unknown;
  error?: string;
};
