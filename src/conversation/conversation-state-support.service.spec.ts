import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { of } from 'rxjs';
import { AiInterpreterService } from '../ai-process/ai-interpreter.service';
import { AiInboundPayloadDto, ChannelType } from '../ai-process/dto/ai-inbound-payload.dto';
import { ConversationStateSupportService } from './conversation-state-support.service';

describe('ConversationStateSupportService citizen followup', () => {
  const payload = (text: string): AiInboundPayloadDto => ({
    correlationId: '123e4567-e89b-42d3-a456-426614174000',
    contactKey: 'whatsapp:phone:5493415551234',
    channel: ChannelType.WHATSAPP,
    channelIdentity: {
      type: 'phone',
      value: '+5493415551234',
      normalizedValue: '5493415551234',
    },
    consolidatedText: text,
    messageCount: 1,
    messages: [],
    firstReceivedAt: new Date().toISOString(),
    lastReceivedAt: new Date().toISOString(),
  });

  let natsClient: { send: jest.Mock };
  let service: ConversationStateSupportService;
  let config: { get: jest.Mock };
  const municipality = {
    id: 'funes', name: 'Municipalidad de Funes', defaultCity: 'Funes',
    country: 'Argentina', isActive: true,
    allowedCountries: ['Argentina'], allowedAdminAreas: ['Santa Fe'],
    categories: [
      { code: 'alumbrado', isActive: true, defaultPriority: 'alta' },
      { code: 'baches_y_pavimento', isActive: true, defaultPriority: 'media' },
    ],
  };
  const claimState = () => ({
    contactKey: payload('').contactKey, phase: 'collecting_claim_data' as const,
    greeted: true, correo: 'citizen@example.com', problema: 'Luminaria apagada',
    direccion: 'San Martin 123', categoria: 'alumbrado' as const,
    prioridad: 'media' as const, mensajes: [], updatedAt: new Date().toISOString(),
  });
  const geocode = {
    status: 'geocode_ok', data: {
      lat: -32.91, lng: -60.81, formattedAddress: 'San Martin 123, Funes',
      provider: 'google-geocoding',
      addressComponents: { country: 'Argentina', adminArea: 'Santa Fe', locality: 'Funes' },
    },
  };

  beforeEach(() => {
    natsClient = {
      send: jest.fn().mockReturnValue(
        of({
          status: 'ok',
          data: {
            trackingCode: 'REC-ABC123',
            status: 'resuelto',
            category: 'alumbrado',
            updatedAt: new Date(2026, 9, 14, 12).toISOString(),
          },
        }),
      ),
    };
    config = { get: jest.fn((key: string, fallback?: string) => key === 'AI_MUNICIPALITY_ID' ? 'funes' : fallback) };
    service = new ConversationStateSupportService(
      {} as AiInterpreterService,
      config as unknown as ConfigService,
      natsClient as never,
    );
  });

  it('records a confirmation against code and canonical WhatsApp contact', async () => {
    await expect(
      service.handleCitizenFollowup(payload('REC-ABC123 CONFORME')),
    ).resolves.toMatchObject({ status: 'citizen_response_recorded' });

    expect(natsClient.send).toHaveBeenNthCalledWith(
      1,
      'reclamos.whatsapp-tracking',
      { codigoSeguimiento: 'REC-ABC123', contactKey: payload('').contactKey },
    );
    expect(natsClient.send).toHaveBeenNthCalledWith(
      2,
      'reclamos.citizen.response',
      expect.objectContaining({
        trackingCode: 'REC-ABC123',
        tipo: 'confirmada',
        contactKey: payload('').contactKey,
      }),
    );
  });

  it('records disconformity and preserves the citizen comment', async () => {
    await service.handleCitizenFollowup(
      payload('REC-ABC123 DISCONFORME: la luminaria sigue apagada'),
    );

    expect(natsClient.send).toHaveBeenNthCalledWith(
      2,
      'reclamos.citizen.response',
      expect.objectContaining({
        tipo: 'disconforme',
        comentario: 'la luminaria sigue apagada',
      }),
    );
  });

  it('reopens the claim when the citizen requests a new intervention', async () => {
    await service.handleCitizenFollowup(
      payload('REC-ABC123 REABRIR: sigue sin resolverse'),
    );

    expect(natsClient.send).toHaveBeenNthCalledWith(
      2,
      'reclamos.citizen.reopen',
      expect.objectContaining({
        trackingCode: 'REC-ABC123',
        contactKey: payload('').contactKey,
        motivo: 'sigue sin resolverse',
      }),
    );
  });

  it('reopens a closed claim after a disconformity response', async () => {
    natsClient.send.mockReturnValueOnce(
      of({
        status: 'ok',
        data: {
          trackingCode: 'REC-ABC123',
          status: 'cerrado',
          category: 'alumbrado',
          updatedAt: '2026-10-14T12:00:00.000Z',
        },
      }),
    );

    await expect(
      service.handleCitizenFollowup(
        payload('REC-ABC123 DISCONFORME: sigue sin resolverse'),
      ),
    ).resolves.toMatchObject({ status: 'claim_reopened' });
    expect(natsClient.send).toHaveBeenNthCalledWith(
      2,
      'reclamos.citizen.reopen',
      expect.objectContaining({ motivo: 'sigue sin resolverse' }),
    );
  });

  it.each([
    'Cual es el estado de REC-ABC123?',
    'estado rec-abc123',
    'rec-abc123',
    'Mi reclamo REC-ABC123 sigue pendiente.',
    'Quiero saber el estado de mi reclamo\nrec-abc123',
    '¿Cuál es el estado de mi reclamo REC-ABC123? Todavía no se resolvió.',
    'ESTADO ABC123',
    'estado: abc123',
  ])('returns only public status for "%s" without submitting a citizen response', async (text) => {
    await expect(
      service.handleCitizenFollowup(payload(text)),
    ).resolves.toMatchObject({
      status: 'tracking_found',
      assistantMessage:
        'Reclamo REC-ABC123\nEstado: Resuelto\nCategoría: Alumbrado\nÚltima actualización: 14/10/2026\n\n' +
        'El municipio lo marcó como resuelto. Si quedó bien, respondé REC-ABC123 CONFORME. Si el problema sigue, respondé REC-ABC123 DISCONFORME.',
    });
    expect(natsClient.send).toHaveBeenCalledTimes(1);
    expect(natsClient.send).toHaveBeenCalledWith(
      'reclamos.whatsapp-tracking',
      { codigoSeguimiento: 'REC-ABC123', contactKey: payload('').contactKey },
    );
  });

  it.each(['¿En qué quedó mi reclamo?', 'Quiero consultar mi reclamo', '/estado', 'ESTADO REC-'])(
    'asks for the code before any lookup for "%s"',
    async (text) => {
      await expect(service.handleCitizenFollowup(payload(text))).resolves.toMatchObject({
        status: 'tracking_code_required',
        awaitingTrackingCode: true,
        assistantMessage: expect.stringContaining('código de seguimiento'),
      });
      expect(natsClient.send).not.toHaveBeenCalled();
    },
  );

  it('accepts a bare code as reply only while awaiting it', async () => {
    natsClient.send.mockReturnValueOnce(
      of({
        status: 'ok',
        data: {
          trackingCode: 'REC-672C3NEYGAPD',
          status: 'pendiente',
          category: 'agua_y_cloacas',
          updatedAt: '2026-12-02T14:00:00.000Z',
        },
      }),
    );

    await expect(
      service.handleCitizenFollowup(payload('672C3NEYGAPD'), true),
    ).resolves.toMatchObject({
      status: 'tracking_found',
      assistantMessage: expect.stringContaining('Categoría: Agua y cloacas'),
    });
    expect(natsClient.send).toHaveBeenCalledWith('reclamos.whatsapp-tracking', {
      codigoSeguimiento: 'REC-672C3NEYGAPD',
      contactKey: payload('').contactKey,
    });

    natsClient.send.mockClear();
    await expect(
      service.handleCitizenFollowup(payload('672C3NEYGAPD')),
    ).resolves.toBeNull();
    expect(natsClient.send).not.toHaveBeenCalled();
  });

  it('asks the citizen to pick one code without looking up either claim', async () => {
    await expect(
      service.handleCitizenFollowup(payload('ESTADO REC-ABC123 y REC-DEF456')),
    ).resolves.toMatchObject({
      status: 'tracking_code_required',
      awaitingTrackingCode: true,
      assistantMessage: expect.stringContaining('Mandame uno solo'),
    });
    expect(natsClient.send).not.toHaveBeenCalled();
  });

  it('offers to retry without revealing whether another contact owns the code', async () => {
    natsClient.send.mockReturnValueOnce(of({ status: 'not_found', data: null }));

    await expect(
      service.handleCitizenFollowup(payload('ESTADO REC-ABC123')),
    ).resolves.toEqual({
      status: 'tracking_not_found',
      awaitingTrackingCode: true,
      assistantMessage:
        'No encontré un reclamo con ese código asociado a este número. Revisá que esté bien escrito y mandámelo de nuevo.',
    });
  });

  it('does not invoke reclamo actions when code/contact do not match', async () => {
    natsClient.send.mockReturnValueOnce(of({ status: 'not_found', data: null }));

    await expect(
      service.handleCitizenFollowup(payload('REC-ABC123 CONFORME')),
    ).resolves.toMatchObject({
      status: 'citizen_response_not_found',
      assistantMessage: expect.stringContaining('No encontré ese reclamo'),
    });
    expect(natsClient.send).toHaveBeenCalledTimes(1);
  });

  it('classifies small talk and claim content in citizen messages', () => {
    expect(['gracias', 'Muchas gracias!', 'ok', 'dale', '👍'].every((t) => service.isCourtesyMessage(t))).toBe(true);
    expect(service.isCourtesyMessage('ok, hay un bache')).toBe(false);
    expect(['?', '¿?', 'hola?', 'sigue ahi?'].every((t) => service.isNudgeMessage(t))).toBe(true);
    expect(service.isClaimIntentOnly('Hola, quiero hacer un reclamo')).toBe(true);
    expect(service.looksLikeClaimContent('38903843, zanja tapada, montevideo 1963')).toBe(true);
    expect(service.looksLikeClaimContent('Hay un bache en San Martin 450')).toBe(true);
    expect(service.looksLikeClaimContent('Hola, quiero hacer un reclamo')).toBe(false);
    expect(service.looksLikeClaimContent('buenas tardes')).toBe(false);
  });

  it('leaves unrelated messages to the regular conversation flow', async () => {
    await expect(
      service.handleCitizenFollowup(payload('Hola, quiero hacer un reclamo')),
    ).resolves.toBeNull();
    await expect(
      service.handleCitizenFollowup(payload('El estado de la calle es malo'), true),
    ).resolves.toBeNull();
    await expect(
      service.handleCitizenFollowup({ ...payload('ESTADO REC-ABC123'), channel: ChannelType.WEB }),
    ).resolves.toBeNull();
    expect(natsClient.send).not.toHaveBeenCalled();
  });

  it.each([
    { ...municipality, isActive: false },
    { ...municipality, id: 'otro_municipio' },
    { ...municipality, categories: [] },
    { ...municipality, categories: [{ ...municipality.categories[0], isActive: false }] },
  ])('blocks unconfigured, inactive or mismatched catalogs/categories', async (configuration) => {
    natsClient.send.mockReturnValue(of(configuration));
    await expect(service.createClaim(payload(''), claimState())).resolves.toMatchObject({ success: false });
    expect(natsClient.send).toHaveBeenCalledTimes(1);
    expect(natsClient.send).not.toHaveBeenCalledWith('reclamos.create', expect.anything());
  });

  it('blocks creation when no municipality is bound to the channel', async () => {
    config.get.mockReturnValue(undefined);
    await expect(service.createClaim(payload(''), claimState())).resolves.toMatchObject({ success: false });
    expect(natsClient.send).not.toHaveBeenCalled();
  });

  it('fails closed when the municipal catalog is unavailable', async () => {
    natsClient.send.mockImplementation(() => { throw new Error('catalog unavailable'); });
    await expect(service.createClaim(payload(''), claimState())).resolves.toMatchObject({ success: false });
    expect(natsClient.send).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ...geocode, status: 'geocode_not_found' },
    { ...geocode, data: { ...geocode.data, lat: 91 } },
    { ...geocode, data: { ...geocode.data, addressComponents: undefined } },
    { ...geocode, data: { ...geocode.data, addressComponents: { ...geocode.data.addressComponents, locality: 'Rosario' } } },
    { ...geocode, data: { ...geocode.data, addressComponents: { ...geocode.data.addressComponents, country: 'Uruguay' } } },
    { ...geocode, data: { ...geocode.data, addressComponents: { ...geocode.data.addressComponents, adminArea: 'Buenos Aires' } } },
    { ...geocode, data: { ...geocode.data, addressComponents: { ...geocode.data.addressComponents, country: null } } },
  ])('rejects invalid or out-of-coverage geocoding: %j', async (response) => {
    natsClient.send.mockImplementation((pattern: string) => of(
      pattern === 'municipalities.config.get' ? municipality : response,
    ));
    await expect(service.createClaim(payload(''), claimState())).resolves.toMatchObject({
      success: false, addressOutOfServiceArea: true, serviceArea: 'Funes',
    });
    expect(natsClient.send).toHaveBeenCalledTimes(2);
    expect(natsClient.send).not.toHaveBeenCalledWith('reclamos.create', expect.anything());
  });

  it('uses the bound catalog ID rather than deriving it from locality or citizen metadata', async () => {
    config.get.mockReturnValue('municipio_piloto');
    natsClient.send.mockImplementation((pattern: string) => {
      if (pattern === 'municipalities.config.get') return of({ ...municipality, id: 'municipio_piloto' });
      if (pattern === 'geo.geocode-address') return of(geocode);
      if (pattern === 'reclamos.find-all') return of({ items: [] });
      return of({ reclamoId: 'new-claim-id', trackingCode: 'REC-NEW123' });
    });
    await expect(service.createClaim({ ...payload(''), metadata: { municipalityId: 'otro' } }, claimState()))
      .resolves.toMatchObject({ success: true });
    expect(natsClient.send).toHaveBeenCalledWith('municipalities.config.get', {
      data: { id: 'municipio_piloto' }, context: { userId: 'ms-ai', ip: '' },
    });
    expect(natsClient.send).toHaveBeenCalledWith('geo.geocode-address', expect.objectContaining({ city: 'Funes', country: 'Argentina' }));
    expect(natsClient.send).toHaveBeenCalledWith('reclamos.create', expect.objectContaining({ municipalityId: 'municipio_piloto', prioridad: 'alta' }));
  });

  it('stores nearby same-category open claims as suggestions without blocking creation', async () => {
    const existingClaim = {
      id: 'existing-claim-id',
      codigoSeguimiento: 'REC-OLD123',
      problema: 'Luminaria apagada en la esquina',
      direccion: 'San Martin 123, Funes',
      lat: -32.91,
      lng: -60.81,
      categoria: 'alumbrado',
      estado: 'pendiente',
    };
    natsClient.send.mockImplementation((pattern: string, request: { estado?: string }) => {
      if (pattern === 'municipalities.config.get') return of(municipality);
      if (pattern === 'geo.geocode-address') {
        return of({
          status: 'geocode_ok',
          data: {
            lat: -32.91,
            lng: -60.81,
            formattedAddress: 'San Martin 123, Funes',
            provider: 'google-geocoding',
            addressComponents: {
              country: 'Argentina',
              adminArea: 'Santa Fe',
              locality: 'Funes',
            },
          },
        });
      }
      if (pattern === 'reclamos.find-all') {
        return of({
          items:
            request.estado === 'pendiente'
              ? [
                  existingClaim,
                  {
                    ...existingClaim,
                    id: 'other-category',
                    codigoSeguimiento: 'REC-OTHER1',
                    categoria: 'residuos',
                  },
                  {
                    ...existingClaim,
                    id: 'far-away',
                    codigoSeguimiento: 'REC-FAR123',
                    lat: -32.95,
                    lng: -60.85,
                  },
                ]
              : [],
          pagination: { totalItems: 3 },
        });
      }
      return of({
        reclamoId: 'new-claim-id',
        trackingCode: 'REC-NEW123',
        status: 'created',
        createdAt: new Date().toISOString(),
        message: 'Reclamo creado',
        data: { problema: 'Luminaria apagada en la esquina', direccion: 'San Martin 123, Funes', lat: -32.91, lng: -60.81 },
      });
    });

    const result = await service.createClaim(payload(''), {
      contactKey: payload('').contactKey,
      phase: 'collecting_claim_data',
      greeted: true,
      correo: 'citizen@example.com',
      problema: 'Luminaria apagada en la esquina',
      direccion: 'San Martin 123',
      categoria: 'alumbrado',
      prioridad: 'media',
      mensajes: [],
      updatedAt: new Date().toISOString(),
    });

    expect(result.success).toBe(true);
    const createCall = natsClient.send.mock.calls.find(
      ([pattern]) => pattern === 'reclamos.create',
    );
    expect(createCall?.[1]).toMatchObject({ municipalityId: 'funes', prioridad: 'alta' });
    expect(createCall?.[1]).not.toHaveProperty('areaId');
    expect(createCall?.[1].metadata.posiblesDuplicados).toEqual([
      expect.objectContaining({
        reclamoId: 'existing-claim-id',
        codigoSeguimiento: 'REC-OLD123',
        distanciaMetros: 0,
      }),
    ]);
    expect(createCall?.[1].metadata.posiblesDuplicados).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reclamoId: 'other-category' }),
        expect.objectContaining({ reclamoId: 'far-away' }),
      ]),
    );
    expect(natsClient.send).toHaveBeenCalledWith(
      'reclamos.find-all',
      expect.objectContaining({ estado: 'pendiente', categoria: 'alumbrado', municipalityId: 'funes' }),
    );
    expect(natsClient.send).toHaveBeenCalledWith(
      'reclamos.find-all',
      expect.objectContaining({ estado: 'en_proceso', categoria: 'alumbrado', municipalityId: 'funes' }),
    );
  });

  it('continues claim creation if duplicate lookup is unavailable', async () => {
    natsClient.send.mockImplementation((pattern: string) => {
      if (pattern === 'municipalities.config.get') return of(municipality);
      if (pattern === 'geo.geocode-address') {
        return of({
          status: 'geocode_ok',
          data: {
            lat: -32.91,
            lng: -60.81,
            formattedAddress: 'San Martin 123, Funes',
            provider: 'google-geocoding',
            addressComponents: { country: 'Argentina', adminArea: 'Santa Fe', locality: 'Funes' },
          },
        });
      }
      if (pattern === 'reclamos.find-all') {
        throw new Error('claims query unavailable');
      }
      return of({
        reclamoId: 'new-claim-id',
        trackingCode: 'REC-NEW123',
        status: 'created',
        createdAt: new Date().toISOString(),
        message: 'Reclamo creado',
        data: { problema: 'Bache', direccion: 'San Martin 123, Funes', lat: -32.91, lng: -60.81 },
      });
    });

    await expect(
      service.createClaim(payload(''), {
        contactKey: payload('').contactKey,
        phase: 'collecting_claim_data',
        greeted: true,
        correo: 'citizen@example.com',
        problema: 'Bache',
        direccion: 'San Martin 123',
        categoria: 'baches_y_pavimento',
        prioridad: 'media',
        mensajes: [],
        updatedAt: new Date().toISOString(),
      }),
    ).resolves.toMatchObject({ success: true });
    expect(natsClient.send).toHaveBeenCalledWith(
      'reclamos.create',
      expect.objectContaining({ canal: 'whatsapp' }),
    );
  });
});