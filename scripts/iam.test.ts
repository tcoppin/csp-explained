import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROLE_BOUNDARY as NAME } from '../infra/lib/site-stack.ts';

/** The policies DEPLOY.md has you create by hand. scripts/stack.test.ts checks the stack puts the boundary on its roles. */
const IAM = join(import.meta.dirname, '..', 'infra', 'iam');
interface Statement {
  Sid: string;
  Effect: string;
  Action: string | string[];
  Resource: string | string[];
  Condition?: Record<string, Record<string, string>>;
}
const statements = (file: string) => (JSON.parse(readFileSync(join(IAM, file), 'utf8')) as { Statement: Statement[] }).Statement;
const actions = (s: Statement) => [s.Action].flat();
const execution = statements('cfn-execution-policy.json');
const boundary = statements('role-boundary-policy.json');

describe("the stack's roles", () => {
  it('are created or given permissions by CloudFormation only with the boundary: a template can never make itself an admin role', () => {
    const changing = ['iam:CreateRole', 'iam:PutRolePolicy', 'iam:DeleteRolePolicy', 'iam:AttachRolePolicy', 'iam:DetachRolePolicy', 'iam:PutRolePermissionsBoundary'];
    const granting = execution.filter((s) => s.Effect === 'Allow' && actions(s).some((a) => changing.includes(a) || a === 'iam:*' || a === '*'));
    expect(granting.map((s) => s.Sid)).toEqual(['StackRolesWithinBoundary']);
    expect(granting[0]!.Condition).toEqual({ StringEquals: { 'iam:PermissionsBoundary': `arn:aws:iam::873379166683:policy/${NAME}` } });
    // Nothing takes the boundary away, or changes what it allows.
    const all = execution.flatMap(actions);
    for (const action of ['iam:DeleteRolePermissionsBoundary', 'iam:CreatePolicyVersion', 'iam:SetDefaultPolicyVersion', 'iam:AttachRolePolicy', 'iam:CreatePolicy']) expect(all).not.toContain(action);
    expect(all.filter((a) => a.startsWith('iam:') && a.includes('*'))).toEqual([]);
  });

  it('can do at most what they do today: the site bucket, its invalidation and their own logs', () => {
    expect(boundary.every((s) => s.Effect === 'Allow')).toBe(true);
    expect(boundary.flatMap(actions).filter((a) => !/^(s3|cloudfront|logs):/.test(a) || a.endsWith(':*'))).toEqual([]);
    for (const s of boundary) for (const r of [s.Resource].flat()) expect(r, s.Sid).toMatch(/^arn:aws:(s3:::cspexplainedsite-\*|cloudfront::873379166683:distribution\/|logs:ca-central-1:873379166683:log-group:CspExplainedSite-)/);
  });
});
