import { ClosedConversationState } from './closed-conversation.state';
import { CollectingClaimDataState } from './collecting-claim-data.state';
import { ConversationStateSupportService } from '../conversation-state-support.service';
import { ChannelIdentityType, ChannelType } from '../../ai-process/dto/ai-inbound-payload.dto';

const basePayload = {
  correlationId: '123e4567-e89b-42d3-a456-426614174000',
  contactKey: 'whatsapp:phone:54911',
  channel: ChannelType.WHATSAPP,
  channelIdentity: {
    type: ChannelIdentityType.PHONE,
    value: '54911',
    normalizedValue: '54911',
  },
  consolidatedText: 'hola',
  messageCount: 1,
  messages: [],
  firstReceivedAt: new Date().toISOString(),
  lastReceivedAt: new Date().toISOString(),
};

const closedState = {
  contactKey: basePayload.contactKey,
  phase: 'closed' as const,
  greeted: true,
  dni: '38903843',
  problema: 'zanja tapada',
  direccion: 'Montevideo 1963',
  lastTrackingCode: 'REC-ABC123',
  mensajes: [],
  updatedAt: new Date().toISOString(),
};

function setup(flags: Partial<Record<'greeting' | 'intent' | 'restart' | 'claim' | 'courtesy', boolean>> = {}) {
  const support = {
    isGreetingMessage: jest.fn().mockReturnValue(Boolean(flags.greeting)),
    isClaimIntentOnly: jest.fn().mockReturnValue(Boolean(flags.intent)),
    shouldRestartAfterClosure: jest.fn().mockReturnValue(Boolean(flags.restart)),
    looksLikeClaimContent: jest.fn().mockReturnValue(Boolean(flags.claim)),
    isCourtesyMessage: jest.fn().mockReturnValue(Boolean(flags.courtesy)),
    makeMensaje: jest.fn((origen: 'usuario' | 'asistente', texto: string) => ({
      origen,
      texto,
      creadoEn: new Date().toISOString(),
    })),
  } as unknown as ConversationStateSupportService;
  const collecting = {
    handle: jest.fn().mockResolvedValue({ state: {}, response: { status: 'claim_created' } }),
  } as unknown as CollectingClaimDataState;
  return { handler: new ClosedConversationState(support, collecting), collecting };
}

describe('ClosedConversationState', () => {
  it('reopens by greeting keeping only the contact data', async () => {
    const { handler } = setup({ greeting: true });
    const result = await handler.handle(basePayload, closedState);

    expect(handler.canHandle('closed')).toBe(true);
    expect(result.state).toMatchObject({ phase: 'collecting_claim_data', dni: '38903843' });
    expect(result.state.problema).toBeUndefined();
    expect(result.state.direccion).toBeUndefined();
    expect(result.response.status).toBe('conversation_reopened_by_greeting');
    expect(result.response.assistantMessage).toContain('REC-ABC123');
  });

  it('processes a new claim sent right away instead of asking for the data again', async () => {
    const { handler, collecting } = setup({ claim: true });
    const payload = { ...basePayload, consolidatedText: 'Hay un bache en San Martin 450' };

    await handler.handle(payload, closedState);

    expect(collecting.handle).toHaveBeenCalledWith(
      payload,
      expect.objectContaining({ phase: 'collecting_claim_data', dni: '38903843' }),
    );
    expect((collecting.handle as jest.Mock).mock.calls[0][1].problema).toBeUndefined();
  });

  it.each([
    { text: 'gracias', flags: { courtesy: true }, expected: '¡De nada!' },
    { text: '?', flags: {}, expected: 'ESTADO REC-ABC123' },
  ])('replies to "$text" instead of staying silent', async ({ text, flags, expected }) => {
    const { handler, collecting } = setup(flags);
    const result = await handler.handle({ ...basePayload, consolidatedText: text }, closedState);

    expect(result.state.phase).toBe('closed');
    expect(result.response.status).toBe('conversation_closed_no_action');
    expect(result.response.assistantMessage).toContain(expected);
    expect(collecting.handle).not.toHaveBeenCalled();
  });
});