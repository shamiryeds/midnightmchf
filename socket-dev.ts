import type { Plugin } from 'vite';
import { Server as HttpServer } from 'http';
import { createSocketServer } from './socket';

let socketInitialized = false;

export function socketDevPlugin(): Plugin {
  return {
    name: 'socket-io-dev',
    configureServer(server) {
      if (socketInitialized) return;
      socketInitialized = true;

      server.httpServer?.on('listening', () => {
        if (server.httpServer) {
          createSocketServer(server.httpServer as HttpServer);
          console.log('Socket.IO attached to dev server');
        }
      });
    },
  };
}
