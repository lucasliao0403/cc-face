import { describe, it, expect, afterEach } from 'vitest';
import { StateServer, StateClient, writeDiscovery, readDiscovery, clearDiscovery } from '../src/ipc.js';
import * as os from 'node:os';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

function tmpSocket(): string {
  return path.join(os.tmpdir(), `claude-face-test-${crypto.randomUUID()}.sock`);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('IPC StateServer / StateClient', () => {
  const servers: StateServer[] = [];
  const clients: StateClient[] = [];

  afterEach(() => {
    for (const c of clients) c.close();
    clients.length = 0;
    for (const s of servers) s.close();
    servers.length = 0;
  });

  it('server broadcasts state to a connected client', async () => {
    const sock = tmpSocket();
    const server = new StateServer(sock);
    servers.push(server);

    const received: string[] = [];
    const client = new StateClient(sock, (state) => received.push(state));
    clients.push(client);

    // Wait for connection
    await wait(100);

    server.broadcast('thinking');
    await wait(50);

    expect(received).toContain('thinking');
  });

  it('multiple clients receive the same broadcast', async () => {
    const sock = tmpSocket();
    const server = new StateServer(sock);
    servers.push(server);

    const received1: string[] = [];
    const received2: string[] = [];
    const c1 = new StateClient(sock, (state) => received1.push(state));
    const c2 = new StateClient(sock, (state) => received2.push(state));
    clients.push(c1, c2);

    await wait(100);

    server.broadcast('typing');
    await wait(50);

    expect(received1).toContain('typing');
    expect(received2).toContain('typing');
  });

  it('client reconnects after server restart', async () => {
    const sock = tmpSocket();
    let server = new StateServer(sock);

    const received: string[] = [];
    let disconnected = false;
    const client = new StateClient(sock, (state) => received.push(state), {
      onDisconnect() { disconnected = true; },
    });
    clients.push(client);

    await wait(100);

    server.broadcast('idle');
    await wait(50);
    expect(received).toContain('idle');

    // Shut down the old server
    server.close();
    await wait(200);
    expect(disconnected).toBe(true);

    // Start a new server on the same path
    server = new StateServer(sock);
    servers.push(server);

    // Wait for the client to reconnect (1s retry + buffer)
    await wait(1500);

    server.broadcast('thinking');
    await wait(50);

    expect(received).toContain('thinking');
  });

  it('clean shutdown does not throw', async () => {
    const sock = tmpSocket();
    const server = new StateServer(sock);

    const client = new StateClient(sock, () => {});
    await wait(100);

    client.close();
    server.close();
    // No assertion needed — just verifying no uncaught exceptions
  });

  it('client receives shutdown signal and stops retrying', async () => {
    const sock = tmpSocket();
    const server = new StateServer(sock);
    servers.push(server);

    let shutdownReceived = false;
    const client = new StateClient(sock, () => {}, {
      onShutdown() { shutdownReceived = true; },
    });
    clients.push(client);

    await wait(100);

    server.broadcastShutdown();
    await wait(50);

    expect(shutdownReceived).toBe(true);
  });

  it('client with resolver connects when socket becomes available', async () => {
    const sock = tmpSocket();
    let sockPath: string | null = null;

    const received: string[] = [];
    const client = new StateClient(() => sockPath, (state) => received.push(state));
    clients.push(client);

    // Resolver returns null — client retries without connecting
    await wait(200);
    expect(received).toHaveLength(0);

    // Now start server and point resolver to it
    const server = new StateServer(sock);
    servers.push(server);
    sockPath = sock;

    // Wait for retry + connection
    await wait(1500);

    server.broadcast('typing');
    await wait(50);

    expect(received).toContain('typing');
  });
});

describe('Discovery file', () => {
  const discoveryPath = `${os.tmpdir()}/cc-face.active`;

  afterEach(() => {
    try { fs.unlinkSync(discoveryPath); } catch { /* ignore */ }
  });

  it('writeDiscovery / readDiscovery round-trip', () => {
    // Use current PID so the PID-alive check passes
    const sock = `/tmp/cc-face-${process.pid}.sock`;
    writeDiscovery(sock);
    expect(readDiscovery()).toBe(sock);
  });

  it('readDiscovery returns null when PID is dead', () => {
    // PID 99999999 is almost certainly not running
    writeDiscovery('/tmp/cc-face-99999999.sock');
    expect(readDiscovery()).toBeNull();
  });

  it('readDiscovery returns null when file missing', () => {
    try { fs.unlinkSync(discoveryPath); } catch { /* ignore */ }
    expect(readDiscovery()).toBeNull();
  });

  it('clearDiscovery only removes if matching', () => {
    const sock1 = `/tmp/cc-face-${process.pid}.sock`;
    const sock2 = `/tmp/cc-face-${process.pid + 1}.sock`;
    writeDiscovery(sock1);
    clearDiscovery(sock2); // different — should not remove
    expect(readDiscovery()).toBe(sock1);

    clearDiscovery(sock1); // matching — should remove
    expect(readDiscovery()).toBeNull();
  });
});
