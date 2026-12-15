import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { COUNTER_CONCURRENCY, ROLE_BOUNDARY, SiteStack } from '../infra/lib/site-stack.ts';

/** The stack as `cdk synth` writes it, without a domain: what CloudFormation is asked to create. */
const template = Template.fromStack(new SiteStack(new App(), 'CspExplainedSite', { env: { account: '123456789012', region: 'ca-central-1' }, githubRepo: 'owner/repo' }));
const of = (type: string) => Object.values(template.findResources(type)) as { Properties: Record<string, unknown> }[];

describe('the stack', () => {
  it("caps each public counter, so that a flood of requests costs little: a few copies at once, the rest turned away", () => {
    const functions = of('AWS::Lambda::Function');
    expect(functions).toHaveLength(2);
    expect(functions.map((f) => f.Properties.ReservedConcurrentExecutions)).toEqual([COUNTER_CONCURRENCY, COUNTER_CONCURRENCY]);
    expect(COUNTER_CONCURRENCY).toBeLessThanOrEqual(10);
  });

  it('puts the permissions boundary on every role', () => {
    const roles = of('AWS::IAM::Role');
    expect(roles.length).toBeGreaterThanOrEqual(3);
    for (const role of roles) expect(JSON.stringify(role.Properties.PermissionsBoundary)).toContain(`:policy/${ROLE_BOUNDARY}`);
  });
});
