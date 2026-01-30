export type SkillInvocationPolicy = {
  permissions?: string[];
  requirements?: string[];
  constraints?: string[];
};

export type SkillMetadata = {
  name: string;
  description?: string;
  tags?: string[];
  enabled?: boolean;
  invocationPolicy?: SkillInvocationPolicy;
};

export type Skill = {
  id: string;
  filePath: string;
  metadata: SkillMetadata;
  content: string;
};
