import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APIError } from 'openai';
import { AiInterpreterService } from './ai-interpreter.service';
import { AiSecurityService } from './ai-security.service';
import { ClaimKeywordStrategy } from '../ai-security/strategies/claim-keyword.strategy';
import { RedisService } from '../redis/redis.service';

// Sin OPENAI_API_KEY el servicio usa siempre el parser de respaldo.
const buildService = () => {
  const redisClient = {
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
  };
  const config = { get: jest.fn().mockReturnValue(undefined) } as unknown as ConfigService;
  const security = new AiSecurityService(
    { getClient: () => redisClient } as unknown as RedisService,
    config,
    [new ClaimKeywordStrategy()],
  );
  return new AiInterpreterService(config, security);
};

describe('AiInterpreterService (fallback)', () => {
  it('detects zanja as a problem in a full claim message', async () => {
    const result = await buildService().parseClaimText(
      '38903843, zanja tapada, montevideo 1963',
      'whatsapp:phone:1',
    );

    expect(result.dni).toBe('38903843');
    expect(result.problema).toBeDefined();
    expect(result.direccion).toBeDefined();
    expect(result.categoria).toBe('agua_y_cloacas');
  });

  it.each([
    ['olor a gas en la esquina', 'gas', 'alta'],
    ['luminaria apagada en la plaza', 'alumbrado', undefined],
    ['hay un bache enorme', 'baches_y_pavimento', undefined],
  ])('infers the category from "%s"', async (input, categoria, prioridad) => {
    const result = await buildService().parseClaimText(input, 'whatsapp:phone:1');

    expect(result.categoria).toBe(categoria);
    expect(result.prioridad).toBe(prioridad);
  });

  it('infers the category for a short problem answer', async () => {
    const result = await buildService().parseClaimText('zanja tapada', 'whatsapp:phone:1', {
      pendingFields: ['problema'],
    });

    expect(result.categoria).toBe('agua_y_cloacas');
  });

  it('does not treat an address with a category keyword as a problem', async () => {
    const result = await buildService().parseClaimText('plaza san martin 100', 'whatsapp:phone:1', {
      pendingFields: ['direccion'],
    });

    expect(result.direccion).toBe('plaza san martin 100');
    expect(result.problema).toBeUndefined();
    expect(result.categoria).toBeUndefined();
  });

  it('takes a short answer as the problem when the problem was requested', async () => {
    const result = await buildService().parseClaimText('zanja tapada', 'whatsapp:phone:1', {
      pendingFields: ['problema'],
    });

    expect(result).toMatchObject({ understood: true, problema: 'zanja tapada' });
    expect(result.direccion).toBeUndefined();
  });

  it('does not take punctuation-only answers as the problem', async () => {
    const result = await buildService().parseClaimText('?', 'whatsapp:phone:1', {
      pendingFields: ['problema'],
    });

    expect(result.understood).toBe(false);
    expect(result.problema).toBeUndefined();
  });

  it('keeps rejecting short messages without keywords outside a follow-up', async () => {
    await expect(
      buildService().parseClaimText('hola que tal', 'whatsapp:phone:1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('AiInterpreterService (log de errores de OpenAI)', () => {
  it('includes the real APIError message while masking the API key', () => {
    const error = APIError.generate(
      401,
      {
        error: {
          message:
            'Incorrect API key provided: sk-proj-abc123SECRET.\nYou can find your API key at platform.',
          type: 'invalid_request_error',
          code: 'invalid_api_key',
        },
      },
      undefined,
      new Headers(),
    );

    const result = (
      buildService() as unknown as { describeOpenaiError(e: unknown): string }
    ).describeOpenaiError(error);

    expect(result).toContain('status=401');
    expect(result).toContain('code=invalid_api_key');
    expect(result).toContain('message=');
    expect(result).toContain('Incorrect API key provided: sk-***');
    expect(result).not.toContain('abc123SECRET');
    expect(result).not.toContain('\n');
  });
});
