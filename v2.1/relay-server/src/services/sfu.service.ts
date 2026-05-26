import * as mediasoup from 'mediasoup';
import { config } from '../config';

export interface TransportInfo {
  id: string;
  iceParameters: mediasoup.types.IceParameters;
  iceCandidates: mediasoup.types.IceCandidate[];
  dtlsParameters: mediasoup.types.DtlsParameters;
}

export class SfuService {
  private worker: mediasoup.types.Worker | null = null;
  private router: mediasoup.types.Router | null = null;

  // Per-session state: sessionId -> producers (audio from agent)
  private producers = new Map<string, Map<string, mediasoup.types.Producer>>();
  // Per-viewer: viewerId -> transport
  private consumerTransports = new Map<string, mediasoup.types.WebRtcTransport>();
  // Per-agent: sessionId -> transport (agent upload transport)
  private agentTransports = new Map<string, mediasoup.types.WebRtcTransport>();

  async initialize() {
    this.worker = await mediasoup.createWorker({
      logLevel: 'warn',
      rtcMinPort: config.mediasoup.rtcMinPort,
      rtcMaxPort: config.mediasoup.rtcMaxPort,
    });

    this.worker.on('died', () => {
      console.error('[SFU] Worker died, exiting...');
      process.exit(1);
    });

    const mediaCodecs: mediasoup.types.RouterOptions['mediaCodecs'] = [
      {
        kind: 'audio',
        mimeType: 'audio/opus',
        clockRate: 48000,
        channels: 2,
      },
    ];

    this.router = await this.worker.createRouter({ mediaCodecs });
    console.log('[SFU] Router created');
  }

  getRouterRtpCapabilities(): mediasoup.types.RtpCapabilities {
    if (!this.router) throw new Error('SFU not initialized');
    return this.router.rtpCapabilities;
  }

  private buildIceServers(): mediasoup.types.IceServer[] {
    const servers: mediasoup.types.IceServer[] = [
      { urls: 'stun:stun.l.google.com:19302' },
    ];
    if (config.turn.enabled && config.turn.url) {
      servers.push({
        urls: config.turn.url,
        username: config.turn.username,
        credential: config.turn.password,
      });
    }
    return servers;
  }

  // Agent creates a WebRTC transport for sending
  async createAgentTransport(sessionId: string): Promise<{ transport: TransportInfo; params: mediasoup.types.WebRtcTransportOptions }> {
    if (!this.router) throw new Error('SFU not initialized');

    const iceServers = this.buildIceServers();
    const transport = await this.router.createWebRtcTransport({
      listenIps: [{ ip: config.mediasoup.listenIp, announcedIp: config.mediasoup.announcedIp || undefined }],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: config.mediasoup.initialAvailableOutgoingBitrate,
      ...(iceServers.length > 0 ? { iceServers } : {}),
    });

    this.agentTransports.set(sessionId, transport);

    return {
      transport: {
        id: transport.id,
        iceParameters: transport.iceParameters,
        iceCandidates: transport.iceCandidates,
        dtlsParameters: transport.dtlsParameters,
      },
      params: transport,
    };
  }

  // Viewer creates a WebRTC transport for receiving
  async createViewerTransport(viewerId: string): Promise<{ transport: TransportInfo; params: mediasoup.types.WebRtcTransportOptions }> {
    if (!this.router) throw new Error('SFU not initialized');

    const iceServers = this.buildIceServers();
    const transport = await this.router.createWebRtcTransport({
      listenIps: [{ ip: config.mediasoup.listenIp, announcedIp: config.mediasoup.announcedIp || undefined }],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: config.mediasoup.initialAvailableOutgoingBitrate,
      ...(iceServers.length > 0 ? { iceServers } : {}),
    });

    this.consumerTransports.set(viewerId, transport);
    return {
      transport: {
        id: transport.id,
        iceParameters: transport.iceParameters,
        iceCandidates: transport.iceCandidates,
        dtlsParameters: transport.dtlsParameters,
      },
      params: transport,
    };
  }

  async connectTransport(transportId: string, dtlsParameters: mediasoup.types.DtlsParameters, isConsumer: boolean = false) {
    let transport: mediasoup.types.WebRtcTransport | undefined;
    if (isConsumer) {
      transport = this.consumerTransports.get(transportId);
    } else {
      transport = this.findTransportById(transportId);
    }
    if (!transport) throw new Error('Transport not found');
    await transport.connect({ dtlsParameters });
  }

  private findTransportById(id: string): mediasoup.types.WebRtcTransport | undefined {
    for (const [, t] of this.consumerTransports) {
      if (t.id === id) return t;
    }
    for (const [, t] of this.agentTransports) {
      if (t.id === id) return t;
    }
    return undefined;
  }

  // Agent produces audio track
  async produceAudio(sessionId: string, transportId: string, rtpParameters: mediasoup.types.RtpParameters): Promise<string> {
    if (!this.router) throw new Error('SFU not initialized');

    const transport = this.findTransportById(transportId);
    if (!transport) throw new Error('Transport not found');

    const producer = await transport.produce({
      kind: 'audio',
      rtpParameters,
    });

    if (!this.producers.has(sessionId)) {
      this.producers.set(sessionId, new Map());
    }
    this.producers.get(sessionId)!.set(producer.id, producer);

    producer.on('transportclose', () => {
      console.log(`[SFU] Producer ${producer.id} closed (transport)`);
      this.removeProducer(sessionId, producer.id);
    });

    return producer.id;
  }

  // Viewer consumes audio from agent's producer
  async consumeAudio(viewerTransportId: string, sessionId: string, rtpCapabilities: mediasoup.types.RtpCapabilities): Promise<{
    producerId: string;
    id: string;
    kind: string;
    rtpParameters: mediasoup.types.RtpParameters;
  }[]> {
    const transport = this.consumerTransports.get(viewerTransportId);
    if (!transport) throw new Error('Consumer transport not found');

    const sessionProducers = this.producers.get(sessionId);
    if (!sessionProducers || sessionProducers.size === 0) {
      return [];
    }

    const results = [];

    for (const [producerId, producer] of sessionProducers) {
      try {
        const consumer = await transport.consume({
          producerId: producer.id,
          rtpCapabilities,
          paused: false,
        });
        results.push({
          producerId: producer.id,
          id: consumer.id,
          kind: consumer.kind,
          rtpParameters: consumer.rtpParameters,
        });
      } catch (err) {
        console.error(`[SFU] Failed to consume producer ${producer.id}:`, err);
      }
    }

    return results;
  }

  private removeProducer(sessionId: string, producerId: string) {
    const sessionProducers = this.producers.get(sessionId);
    if (sessionProducers) {
      sessionProducers.delete(producerId);
      if (sessionProducers.size === 0) {
        this.producers.delete(sessionId);
      }
    }
  }

  removeViewerTransport(viewerId: string) {
    const transport = this.consumerTransports.get(viewerId);
    if (transport) {
      transport.close();
      this.consumerTransports.delete(viewerId);
    }
  }

  closeSession(sessionId: string) {
    const sessionProducers = this.producers.get(sessionId);
    if (sessionProducers) {
      for (const producer of sessionProducers.values()) {
        producer.close();
      }
      this.producers.delete(sessionId);
    }
    const agentTransport = this.agentTransports.get(sessionId);
    if (agentTransport) {
      agentTransport.close();
      this.agentTransports.delete(sessionId);
    }
  }

  async shutdown() {
    for (const [, t] of this.consumerTransports) {
      t.close();
    }
    for (const [, t] of this.agentTransports) {
      t.close();
    }
    this.consumerTransports.clear();
    this.agentTransports.clear();
    this.producers.clear();
    if (this.router) {
      this.router.close();
    }
    if (this.worker) {
      this.worker.close();
    }
  }
}

export const sfuService = new SfuService();
