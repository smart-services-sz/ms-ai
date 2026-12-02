import { Injectable } from '@nestjs/common';
import { AiInboundPayloadDto } from '../../ai-process/dto/ai-inbound-payload.dto';
import {
  ConversationPhase,
  ConversationState,
} from '../../ai-process/types/conversation-state.type';
import { ConversationStateSupportService } from '../conversation-state-support.service';
import { ConversationMessages } from '../conversation-messages';
import {
  ConversationStateHandler,
  ConversationStateHandlerResult,
} from './conversation-state-handler.interface';
import { CollectingClaimDataState } from './collecting-claim-data.state';

@Injectable()
export class AwaitingIdentityAndClaimState implements ConversationStateHandler {
  constructor(
    private readonly support: ConversationStateSupportService,
    private readonly collectingState: CollectingClaimDataState,
  ) {}

  canHandle(phase: ConversationPhase): boolean {
    return phase === 'awaiting_identity_and_claim';
  }

  async handle(
    payload: AiInboundPayloadDto,
    state: ConversationState,
  ): Promise<ConversationStateHandlerResult> {
    const startedState: ConversationState = {
      ...state,
      contactKey: payload.contactKey,
      phase: 'collecting_claim_data',
      greeted: true,
    };

    // Si el primer mensaje ya trae el reclamo, se procesa directamente en lugar de
    // responder con el saludo y obligar al ciudadano a repetirlo.
    if (this.support.looksLikeClaimContent(payload.consolidatedText)) {
      return this.collectingState.handle(payload, startedState);
    }

    const greetingMessage = ConversationMessages.welcome(
      payload.channel,
      this.support.isClaimIntentOnly(payload.consolidatedText),
    );

    const newState: ConversationState = {
      ...startedState,
      mensajes: [
        ...(state.mensajes || []),
        this.support.makeMensaje('usuario', payload.consolidatedText),
        this.support.makeMensaje('asistente', greetingMessage),
      ],
      updatedAt: new Date().toISOString(),
    };

    return {
      state: newState,
      response: {
        correlationId: payload.correlationId,
        contactKey: payload.contactKey,
        status: 'awaiting_user_data',
        shouldAskAgain: true,
        assistantMessage: greetingMessage,
        state: newState,
      },
    };
  }
}