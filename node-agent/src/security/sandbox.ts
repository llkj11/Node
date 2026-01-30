export type SandboxPolicy = {
  allowedRoots: string[];
  allowExec: boolean;
};

export const defaultSandbox: SandboxPolicy = {
  allowedRoots: ["."],
  allowExec: false
};
