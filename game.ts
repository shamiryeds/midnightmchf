export type HandChoice = 'rock' | 'paper' | 'scissors' | null;
export type ConsequenceType = 'truth' | 'dare' | null;
export type Winner = 'p1' | 'p2' | 'draw' | null;

export type GamePhase =
  | 'waiting_p2'    // P1 created room, waiting for P2
  | 'p1_select'     // Both connected, P1 choosing
  | 'p2_select'     // P1 chose, P2 choosing
  | 'reveal'        // Both chose, showing reveal animation
  | 'reveal_result' // Hands revealed, showing winner
  | 'write_consequence' // Winner writing truth/dare
  | 'show_consequence'  // Loser reading the consequence
  | 'done';         // Round complete

export interface RoomState {
  code: string;
  p1Connected: boolean;
  p2Connected: boolean;
  p1Choice: HandChoice;
  p2Choice: HandChoice;
  p1Name: string;
  p2Name: string;
  phase: GamePhase;
  winner: Winner;
  consequenceType: ConsequenceType;
  consequenceText: string;
  consequenceRevealed: boolean;
}

export interface ServerToClientEvents {
  'room-state': (state: RoomState) => void;
  'error': (message: string) => void;
  'player-joined': (playerName: string) => void;
  'player-left': (playerName: string) => void;
}

export interface ClientToServerEvents {
  'create-room': (playerName: string, callback: (result: { code: string } | { error: string }) => void) => void;
  'join-room': (data: { code: string; playerName: string }, callback: (result: { success: true } | { error: string }) => void) => void;
  'make-choice': (choice: 'rock' | 'paper' | 'scissors') => void;
  'set-consequence-type': (type: 'truth' | 'dare') => void;
  'set-consequence-text': (text: string) => void;
  'reveal-complete': () => void;
  'reset-game': () => void;
}
