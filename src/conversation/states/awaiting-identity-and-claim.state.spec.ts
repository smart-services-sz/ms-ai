import { AwaitingIdentityAndClaimState } from './awaiting-identity-and-claim.state';
import { CollectingClaimDataState } from './collecting-claim-data.state';
import { ConversationStateSupportService } from '../conversation-state-support.service';
import { ChannelIdentityType, ChannelType } from '../../ai-process/dto/ai-inbound-payload.dto';

const payload = {
  correlationId: '123e4567-e89b-42d3-a456-426614174000',
  contactKey: 'whatsapp:phone:54911',
  channel: ChannelType.WHATSAPP,
  channelIdentity: {
    type: ChannelIdentityType.PHONE,
    value: '54911',
    normalizedValue: '54911',
  },
  consolidatedText: 'Hola',
  messageCount: 1,
  messages: [],
  firstReceivedAt: new Date().toISOString(),
  lastReceivedAt: new Date().toISOString(),
};

const initialState = {
  contactKey: payload.contactKey,
  phase: 'awaiting_identity_and_claim' as const,
  greeted: false,
  mensajes: [],
  updatedAt: new Date().toISOString(),
};

function setup(looksLikeClaim: boolean) {
  const support = {
    looksLikeClaimContent: jest.fn().mockReturnValue(looksLikeClaim),
    isClaimIntentOnly: jest.fn().mockReturnValue(false),
    makeMensaje: jest.fn((origen: 'usuario' | 'asistente', texto: string) => ({
      origen,
      texto,
      creadoEn: new Date().toISOString(),
    })),
  } as unknown as ConversationStateSupportService;
  const collecting = {
    handle: jest.fn().mockResolvedValue({ state: {}, response: { status: 'claim_created' } }),
  } as unknown as CollectingClaimDataState;
  return { handler: new AwaitingIdentityAndClaimState(support, collecting), collecting };
}

describe('AwaitingIdentityAndClaimState', () => {
  it('should transition to collecting_claim_data with greeting', async () => {
    const { handler, collecting } = setup(false);
    const result = await handler.handle(payload, initialState);

    expect(handler.canHandle('awaiting_identity_and_claim')).toBe(true);
    expect(result.state.phase).toBe('collecting_claim_data');
    expect(result.state.greeted).toBe(true);
    expect(result.response.status).toBe('awaiting_user_data');
    expect(result.response.assistantMessage).toContain('ESTADO REC-ABC123');
    expect(collecting.handle).not.toHaveBeenCalled();
  });

  it('processes a first message that already contains the claim', async () => {
    const { handler, collecting } = setup(true);
    const firstMessage = { ...payload, consolidatedText: '38903843, zanja tapada, montevideo 1963' };

    await expect(handler.handle(firstMessage, initialState)).resolves.toMatchObject({
      response: { status: 'claim_created' },
    });
    expect(collecting.handle).toHaveBeenCalledWith(
      firstMessage,
      expect.objectContaining({ phase: 'collecting_claim_data', greeted: true }),
    );
  });
});