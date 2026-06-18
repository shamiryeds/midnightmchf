import { useState, useEffect, useRef, useCallback } from 'react';
import { io, type Socket } from 'socket.io-client';
import anime from 'animejs';
import GradientBackground from './components/GradientBackground';
import ParticleBackground from './components/ParticleBackground';
import MusicPlayer from './components/MusicPlayer';
import { IconRock, IconPaper, IconScissors, IconFist } from './components/HandIcons';
import type {
  RoomState,
  HandChoice,
  GamePhase,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@contracts/game';

const SOCKET_URL = import.meta.env.DEV ? 'http://localhost:3000' : window.location.origin;

function handIcon(choice: HandChoice, size?: number) {
  const props = { size, className: 'text-white' };
  switch (choice) {
    case 'rock': return <IconRock {...props} />;
    case 'paper': return <IconPaper {...props} />;
    case 'scissors': return <IconScissors {...props} />;
    default: return <IconFist {...props} size={size || 80} />;
  }
}

function handLabel(choice: HandChoice): string {
  if (!choice) return '???';
  return choice.toUpperCase();
}

type AppScreen = 'landing' | 'create-room' | 'join-room' | 'game';

export default function App() {
  // Navigation
  const [screen, setScreen] = useState<AppScreen>('landing');
  const [error, setError] = useState('');

  // Room & connection
  const [socket, setSocket] = useState<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [playerRole, setPlayerRole] = useState<'p1' | 'p2' | null>(null);
  const [gameStarted, setGameStarted] = useState(false);

  // Form inputs
  const [playerName, setPlayerName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [createdRoomCode, setCreatedRoomCode] = useState('');

  // Consequence writing
  const [writtenPrompt, setWrittenPrompt] = useState('');
  const [displayedPrompt, setDisplayedPrompt] = useState('');
  const [isTyping, setIsTyping] = useState(false);

  // Reveal animation refs
  const leftHandRef = useRef<HTMLDivElement>(null);
  const rightHandRef = useRef<HTMLDivElement>(null);
  const prevPhaseRef = useRef<string>('');

  // Connect to socket on mount
  useEffect(() => {
    const s = io(SOCKET_URL, { path: '/socket.io' });
    setSocket(s);

    s.on('room-state', (state: RoomState) => {
      setRoomState(state);
    });

    s.on('error', (msg: string) => {
      setError(msg);
    });

    s.on('player-joined', () => {
      setGameStarted(true);
    });

    return () => {
      s.disconnect();
    };
  }, []);

  // When both players connected, switch to game screen
  useEffect(() => {
    if (roomState && screen !== 'game' && roomState.p1Connected && roomState.p2Connected) {
      setScreen('game');
      setGameStarted(true);
    }
  }, [roomState?.p1Connected, roomState?.p2Connected]);

  // Reveal animation
  useEffect(() => {
    if (!roomState || !socket) return;
    const currentPhase = roomState.phase;
    const prevPhase = prevPhaseRef.current;

    if (currentPhase === 'reveal' && prevPhase === 'p2_select') {
      const tl = anime.timeline({ easing: 'easeInOutQuad' });

      tl.add({
        targets: [leftHandRef.current, rightHandRef.current],
        rotate: [-10, 10, -10, 0],
        duration: 600,
      });

      tl.add({
        targets: [leftHandRef.current, rightHandRef.current],
        opacity: [1, 0.3, 1],
        duration: 300,
        complete: () => {
          socket.emit('reveal-complete');
        },
      });
    }

    // Typewriter for consequence reveal
    if (currentPhase === 'show_consequence' && prevPhase === 'write_consequence') {
      const text = roomState.consequenceText;
      if (text) {
        setDisplayedPrompt('');
        setIsTyping(true);
        let charIndex = 0;
        const interval = setInterval(() => {
          charIndex++;
          setDisplayedPrompt(text.slice(0, charIndex));
          if (charIndex >= text.length) {
            clearInterval(interval);
            setIsTyping(false);
          }
        }, 35);
      }
    }

    prevPhaseRef.current = currentPhase;
  }, [roomState?.phase]);

  const handleCreateRoom = useCallback(() => {
    if (!socket || !playerName.trim()) return;
    socket.emit('create-room', playerName.trim(), (result) => {
      if ('error' in result) {
        setError(result.error);
      } else {
        setCreatedRoomCode(result.code);
        setPlayerRole('p1');
        setScreen('create-room');
      }
    });
  }, [socket, playerName]);

  const handleJoinRoom = useCallback(() => {
    if (!socket || !playerName.trim() || !roomCode.trim()) return;
    socket.emit('join-room', { code: roomCode.trim(), playerName: playerName.trim() }, (result) => {
      if ('error' in result) {
        setError(result.error);
      } else {
        setPlayerRole('p2');
        setScreen('game');
      }
    });
  }, [socket, playerName, roomCode]);

  const handleMakeChoice = useCallback((choice: 'rock' | 'paper' | 'scissors') => {
    socket?.emit('make-choice', choice);
  }, [socket]);

  const handleConsequenceChoice = useCallback((type: 'truth' | 'dare') => {
    socket?.emit('set-consequence-type', type);
  }, [socket]);

  const handleSubmitConsequence = useCallback(() => {
    if (!writtenPrompt.trim()) return;
    socket?.emit('set-consequence-text', writtenPrompt.trim());
  }, [socket, writtenPrompt]);

  const handleResetGame = useCallback(() => {
    setWrittenPrompt('');
    setDisplayedPrompt('');
    setIsTyping(false);
    socket?.emit('reset-game');
  }, [socket]);

  const handleDone = useCallback(() => {
    setWrittenPrompt('');
    setDisplayedPrompt('');
    setIsTyping(false);
    setScreen('landing');
    setPlayerRole(null);
    setRoomState(null);
    setCreatedRoomCode('');
    setRoomCode('');
    setError('');
    // Disconnect and reconnect to get a fresh socket
    socket?.disconnect();
    const newSocket = io(SOCKET_URL, { path: '/socket.io' });
    setSocket(newSocket);
    newSocket.on('room-state', (state: RoomState) => setRoomState(state));
    newSocket.on('error', (msg: string) => setError(msg));
    newSocket.on('player-joined', () => setGameStarted(true));
  }, [socket]);

  // Determine if it's this player's turn to choose
  const isMyTurn = roomState ? (
    (playerRole === 'p1' && roomState.phase === 'p1_select') ||
    (playerRole === 'p2' && roomState.phase === 'p2_select')
  ) : false;

  // Determine if this player is the winner
  const amIWinner = roomState ? (
    (playerRole === 'p1' && roomState.winner === 'p1') ||
    (playerRole === 'p2' && roomState.winner === 'p2')
  ) : false;

  // Show actual hands (not fists)
  const showActualHands = roomState ? ['reveal_result', 'write_consequence', 'show_consequence', 'done'].includes(roomState.phase) : false;

  // Winner name
  const winnerName = roomState?.winner === 'p1' ? roomState.p1Name :
                     roomState?.winner === 'p2' ? roomState.p2Name : null;

  return (
    <div className="relative w-screen h-screen overflow-hidden">
      <GradientBackground />
      <ParticleBackground />

      <div className="relative z-10 w-full h-full flex flex-col items-center justify-center px-6">
        {/* =============== LANDING SCREEN =============== */}
        {screen === 'landing' && (
          <div className="phase-enter text-center flex flex-col items-center">
            <h1 className="font-display font-bold text-white" style={{ fontSize: 'clamp(40px, 8vw, 64px)', letterSpacing: '-0.03em' }}>
              Midnight Mischief
            </h1>
            <p className="font-body mt-4" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '18px' }}>
              Rock Paper Scissors — with consequences.
            </p>

            <div className="flex flex-col sm:flex-row gap-4 mt-10">
              <button className="glass-btn" style={{ minWidth: '160px' }} onClick={() => { setScreen('create-room'); setError(''); }}>
                Create Room
              </button>
              <button className="glass-btn" style={{ minWidth: '160px' }} onClick={() => { setScreen('join-room'); setError(''); }}>
                Join Room
              </button>
            </div>

            <p className="font-body mt-8" style={{ color: 'rgba(255,255,255,0.35)', fontSize: '14px', maxWidth: '320px' }}>
              Play Truth or Dare with a friend across different devices.
            </p>
          </div>
        )}

        {/* =============== CREATE ROOM =============== */}
        {screen === 'create-room' && !createdRoomCode && (
          <div className="phase-enter text-center flex flex-col items-center w-full max-w-[400px]">
            <h2 className="font-display font-semibold text-white" style={{ fontSize: 'clamp(28px, 5vw, 36px)', letterSpacing: '-0.02em' }}>
              Create Room
            </h2>
            <p className="font-body mt-2" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
              Enter your name to create a game room.
            </p>

            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Your name"
              className="font-body w-full mt-6"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '16px',
                padding: '16px 20px',
                color: '#ffffff',
                fontSize: '16px',
                outline: 'none',
                caretColor: '#ff1744',
              }}
              onFocus={(e) => { e.currentTarget.style.borderColor = 'rgba(255,23,68,0.4)'; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; }}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateRoom()}
              maxLength={20}
            />

            {error && <p className="font-body mt-3" style={{ color: '#ff1744', fontSize: '14px' }}>{error}</p>}

            <button className="glass-btn mt-6 w-full" onClick={handleCreateRoom} disabled={!playerName.trim()}>
              Create Room
            </button>

            <button className="font-body mt-4" style={{ color: 'rgba(255,255,255,0.4)', fontSize: '14px', background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setScreen('landing')}>
              Back
            </button>
          </div>
        )}

        {/* =============== WAITING FOR P2 =============== */}
        {screen === 'create-room' && createdRoomCode && roomState && !roomState.p2Connected && (
          <div className="phase-enter text-center flex flex-col items-center w-full max-w-[400px]">
            <h2 className="font-display font-semibold text-white" style={{ fontSize: 'clamp(28px, 5vw, 36px)', letterSpacing: '-0.02em' }}>
              Room Created
            </h2>
            <p className="font-body mt-2" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
              Share this code with Player 2:
            </p>

            <div
              className="font-display font-bold mt-6 text-white"
              style={{
                fontSize: '56px',
                letterSpacing: '0.15em',
                background: 'rgba(255,23,68,0.08)',
                border: '2px solid rgba(255,23,68,0.3)',
                borderRadius: '20px',
                padding: '20px 40px',
                userSelect: 'all',
              }}
            >
              {createdRoomCode}
            </div>

            <div className="mt-4 flex items-center gap-2">
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#ff1744', animation: 'pulse 2s infinite' }} />
              <span className="font-body" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '14px' }}>
                Waiting for Player 2 to join...
              </span>
            </div>

            <p className="font-body mt-6" style={{ color: 'rgba(255,255,255,0.35)', fontSize: '13px' }}>
              Or share this link:<br />
              <span style={{ color: 'rgba(255,255,255,0.5)', userSelect: 'all' }}>
                {window.location.origin}?room={createdRoomCode}
              </span>
            </p>
          </div>
        )}

        {/* =============== JOIN ROOM =============== */}
        {screen === 'join-room' && (
          <div className="phase-enter text-center flex flex-col items-center w-full max-w-[400px]">
            <h2 className="font-display font-semibold text-white" style={{ fontSize: 'clamp(28px, 5vw, 36px)', letterSpacing: '-0.02em' }}>
              Join Room
            </h2>
            <p className="font-body mt-2" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
              Enter the room code from Player 1.
            </p>

            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="Your name"
              className="font-body w-full mt-6"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '16px',
                padding: '16px 20px',
                color: '#ffffff',
                fontSize: '16px',
                outline: 'none',
                caretColor: '#ff1744',
              }}
              onFocus={(e) => { e.currentTarget.style.borderColor = 'rgba(255,23,68,0.4)'; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; }}
              maxLength={20}
            />

            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Room code (e.g. A3B7)"
              className="font-body w-full mt-4"
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: '16px',
                padding: '16px 20px',
                color: '#ffffff',
                fontSize: '16px',
                outline: 'none',
                caretColor: '#ff1744',
                textAlign: 'center',
                letterSpacing: '0.2em',
                fontWeight: 600,
              }}
              onFocus={(e) => { e.currentTarget.style.borderColor = 'rgba(255,23,68,0.4)'; }}
              onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; }}
              onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
              maxLength={4}
            />

            {error && <p className="font-body mt-3" style={{ color: '#ff1744', fontSize: '14px' }}>{error}</p>}

            <button className="glass-btn mt-6 w-full" onClick={handleJoinRoom} disabled={!playerName.trim() || !roomCode.trim()}>
              Join Room
            </button>

            <button className="font-body mt-4" style={{ color: 'rgba(255,255,255,0.4)', fontSize: '14px', background: 'none', border: 'none', cursor: 'pointer' }} onClick={() => setScreen('landing')}>
              Back
            </button>
          </div>
        )}

        {/* =============== GAME SCREEN =============== */}
        {screen === 'game' && roomState && (
          <div className="phase-enter text-center flex flex-col items-center w-full max-w-[680px]">

            {/* Player info bar */}
            <div className="flex items-center justify-center gap-4 mb-6">
              <div className="flex items-center gap-2">
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: roomState.p1Connected ? '#4ade80' : '#ef4444' }} />
                <span className="font-body" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '14px' }}>
                  {roomState.p1Name}
                </span>
              </div>
              <span style={{ color: 'rgba(255,255,255,0.2)' }}>vs</span>
              <div className="flex items-center gap-2">
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: roomState.p2Connected ? '#4ade80' : '#ef4444' }} />
                <span className="font-body" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '14px' }}>
                  {roomState.p2Name}
                </span>
              </div>
            </div>

            {/* WAITING FOR P2 */}
            {roomState.phase === 'waiting_p2' && (
              <div className="flex flex-col items-center">
                <p className="font-body" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '18px' }}>
                  Waiting for opponent...
                </p>
                <p className="font-display font-bold mt-4 text-white" style={{ fontSize: '48px', letterSpacing: '0.15em' }}>
                  {createdRoomCode}
                </p>
              </div>
            )}

            {/* P1 SELECT */}
            {roomState.phase === 'p1_select' && (
              <div className="flex flex-col items-center">
                {isMyTurn ? (
                  <>
                    <h2 className="font-display font-semibold text-white" style={{ fontSize: '28px' }}>Your Turn</h2>
                    <p className="font-body mt-2" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
                      Choose your weapon
                    </p>
                    <div className="flex flex-col sm:flex-row gap-4 mt-8 w-full">
                      {(['rock', 'paper', 'scissors'] as const).map((choice) => (
                        <button
                          key={choice}
                          className="glass-card flex-1 flex flex-col items-center justify-center py-8 px-6 cursor-pointer"
                          style={{ minHeight: '140px' }}
                          onClick={() => handleMakeChoice(choice)}
                        >
                          {handIcon(choice, 60)}
                          <span className="font-display font-medium mt-4 text-white" style={{ fontSize: '18px' }}>
                            {choice.charAt(0).toUpperCase() + choice.slice(1)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <h2 className="font-display font-semibold text-white" style={{ fontSize: '28px' }}>
                      {roomState.p1Name}'s Turn
                    </h2>
                    <p className="font-body mt-4" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '16px' }}>
                      Waiting for them to choose...
                    </p>
                    <div className="mt-8" style={{ width: 40, height: 40, border: '3px solid rgba(255,255,255,0.1)', borderTop: '3px solid #ff1744', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                  </>
                )}
              </div>
            )}

            {/* P2 SELECT */}
            {roomState.phase === 'p2_select' && (
              <div className="flex flex-col items-center">
                {isMyTurn ? (
                  <>
                    <h2 className="font-display font-semibold text-white" style={{ fontSize: '28px' }}>Your Turn</h2>
                    <p className="font-body mt-2" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
                      Choose your weapon
                    </p>
                    <div className="flex flex-col sm:flex-row gap-4 mt-8 w-full">
                      {(['rock', 'paper', 'scissors'] as const).map((choice) => (
                        <button
                          key={choice}
                          className="glass-card flex-1 flex flex-col items-center justify-center py-8 px-6 cursor-pointer"
                          style={{ minHeight: '140px' }}
                          onClick={() => handleMakeChoice(choice)}
                        >
                          {handIcon(choice, 60)}
                          <span className="font-display font-medium mt-4 text-white" style={{ fontSize: '18px' }}>
                            {choice.charAt(0).toUpperCase() + choice.slice(1)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <>
                    <h2 className="font-display font-semibold text-white" style={{ fontSize: '28px' }}>
                      {roomState.p2Name}'s Turn
                    </h2>
                    <p className="font-body mt-4" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '16px' }}>
                      Waiting for them to choose...
                    </p>
                    <div className="mt-8" style={{ width: 40, height: 40, border: '3px solid rgba(255,255,255,0.1)', borderTop: '3px solid #ff1744', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                  </>
                )}
              </div>
            )}

            {/* REVEAL or REVEAL_RESULT */}
            {(roomState.phase === 'reveal' || roomState.phase === 'reveal_result') && (
              <div className="flex flex-col items-center w-full">
                <div className="flex items-center justify-center gap-6 sm:gap-12 w-full">
                  {/* P1 Hand */}
                  <div className="flex flex-col items-center">
                    <span className="font-body text-sm mb-3" style={{ color: 'rgba(255,255,255,0.35)', letterSpacing: '0.04em' }}>
                      {roomState.p1Name}
                    </span>
                    <div
                      ref={leftHandRef}
                      className={`flex items-center justify-center transition-opacity duration-300 ${
                        showActualHands && roomState.winner === 'p1' ? 'win-glow rounded-full p-4' : ''
                      } ${showActualHands && roomState.winner === 'p2' ? 'opacity-40' : ''}`}
                      style={{ minWidth: '100px', minHeight: '100px' }}
                    >
                      {showActualHands ? handIcon(roomState.p1Choice, 80) : handIcon('rock', 80)}
                    </div>
                    <span className="font-display font-semibold mt-3" style={{ color: showActualHands && roomState.winner === 'p1' ? '#ff1744' : 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
                      {showActualHands ? handLabel(roomState.p1Choice) : '???'}
                    </span>
                    {showActualHands && roomState.winner === 'p1' && (
                      <span className="font-display font-bold mt-1" style={{ color: '#ff1744', fontSize: '14px' }}>WINS!</span>
                    )}
                  </div>

                  {/* VS / DRAW */}
                  <div className="flex flex-col items-center">
                    {showActualHands && roomState.winner === 'draw' ? (
                      <span className="font-display font-bold" style={{ color: 'rgba(255,255,255,0.35)', fontSize: 'clamp(24px, 4vw, 36px)' }}>DRAW</span>
                    ) : (
                      <span className="font-display font-bold" style={{ color: 'rgba(255,255,255,0.2)', fontSize: 'clamp(28px, 5vw, 40px)' }}>VS</span>
                    )}
                  </div>

                  {/* P2 Hand */}
                  <div className="flex flex-col items-center">
                    <span className="font-body text-sm mb-3" style={{ color: 'rgba(255,255,255,0.35)', letterSpacing: '0.04em' }}>
                      {roomState.p2Name}
                    </span>
                    <div
                      ref={rightHandRef}
                      className={`flex items-center justify-center transition-opacity duration-300 ${
                        showActualHands && roomState.winner === 'p2' ? 'win-glow rounded-full p-4' : ''
                      } ${showActualHands && roomState.winner === 'p1' ? 'opacity-40' : ''}`}
                      style={{ minWidth: '100px', minHeight: '100px' }}
                    >
                      {showActualHands ? handIcon(roomState.p2Choice, 80) : handIcon('rock', 80)}
                    </div>
                    <span className="font-display font-semibold mt-3" style={{ color: showActualHands && roomState.winner === 'p2' ? '#ff1744' : 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
                      {showActualHands ? handLabel(roomState.p2Choice) : '???'}
                    </span>
                    {showActualHands && roomState.winner === 'p2' && (
                      <span className="font-display font-bold mt-1" style={{ color: '#ff1744', fontSize: '14px' }}>WINS!</span>
                    )}
                  </div>
                </div>

                {/* Consequence buttons or Play Again */}
                {showActualHands && (
                  <div className="mt-10 flex flex-col items-center" style={{ opacity: 0, animation: 'phaseIn 500ms ease-out 400ms forwards' }}>
                    {roomState.winner === 'draw' ? (
                      <button className="glass-btn" onClick={handleResetGame}>
                        Play Again
                      </button>
                    ) : (
                      <>
                        <p className="font-body mb-6" style={{ color: 'rgba(255,255,255,0.6)', fontSize: '16px' }}>
                          {winnerName}, choose your consequence
                        </p>
                        <div className="flex gap-4">
                          <button className="glass-btn" style={{ minWidth: '120px' }} onClick={() => handleConsequenceChoice('truth')}>
                            Truth
                          </button>
                          <button className="glass-btn" style={{ minWidth: '120px', borderColor: 'rgba(255, 23, 68, 0.3)' }} onClick={() => handleConsequenceChoice('dare')}>
                            Dare
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* WRITE CONSEQUENCE */}
            {roomState.phase === 'write_consequence' && (
              <div className="phase-enter text-center flex flex-col items-center w-full max-w-[520px]">
                <div className="consequence-card w-full">
                  {amIWinner ? (
                    <>
                      <h2 className="font-display font-semibold text-white" style={{ fontSize: 'clamp(22px, 4vw, 28px)', letterSpacing: '-0.02em' }}>
                        You won! Write your{' '}
                        <span style={{ color: '#ff1744' }}>{roomState.consequenceType === 'truth' ? 'Truth' : 'Dare'}</span>
                      </h2>
                      <p className="font-body mt-3" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '15px' }}>
                        Make it good — {roomState.winner === 'p1' ? roomState.p2Name : roomState.p1Name} has to do it.
                      </p>

                      <textarea
                        value={writtenPrompt}
                        onChange={(e) => setWrittenPrompt(e.target.value)}
                        placeholder={roomState.consequenceType === 'truth'
                          ? "e.g. What's the most embarrassing thing you've done this week?"
                          : "e.g. Do your best impression of a cat for 30 seconds..."
                        }
                        className="font-body w-full mt-6 resize-none focus:outline-none"
                        style={{
                          background: 'rgba(255,255,255,0.04)',
                          border: '1px solid rgba(255,255,255,0.1)',
                          borderRadius: '16px',
                          padding: '20px',
                          color: '#ffffff',
                          fontSize: '16px',
                          lineHeight: 1.5,
                          minHeight: '120px',
                          caretColor: '#ff1744',
                        }}
                        onFocus={(e) => { e.currentTarget.style.borderColor = 'rgba(255,23,68,0.4)'; e.currentTarget.style.boxShadow = '0 0 20px rgba(255,23,68,0.08)'; }}
                        onBlur={(e) => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; e.currentTarget.style.boxShadow = 'none'; }}
                      />

                      <div className="mt-6">
                        <button
                          className="glass-btn"
                          onClick={handleSubmitConsequence}
                          disabled={!writtenPrompt.trim()}
                          style={{ opacity: writtenPrompt.trim() ? 1 : 0.4, cursor: writtenPrompt.trim() ? 'pointer' : 'not-allowed' }}
                        >
                          Send it
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <h2 className="font-display font-semibold text-white" style={{ fontSize: 'clamp(22px, 4vw, 28px)', letterSpacing: '-0.02em' }}>
                        {winnerName} is writing your{' '}
                        <span style={{ color: '#ff1744' }}>{roomState.consequenceType === 'truth' ? 'Truth' : 'Dare'}</span>
                        ...
                      </h2>
                      <div className="mt-8" style={{ width: 40, height: 40, border: '3px solid rgba(255,255,255,0.1)', borderTop: '3px solid #ff1744', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
                    </>
                  )}
                </div>
              </div>
            )}

            {/* SHOW CONSEQUENCE */}
            {roomState.phase === 'show_consequence' && (
              <div className="phase-enter text-center flex flex-col items-center w-full max-w-[520px]">
                <div className="consequence-card w-full">
                  <h2 className="font-display font-semibold text-white" style={{ fontSize: 'clamp(22px, 4vw, 28px)', letterSpacing: '-0.02em' }}>
                    {!amIWinner ? (
                      <>
                        Your <span style={{ color: '#ff1744' }}>{roomState.consequenceType === 'truth' ? 'Truth' : 'Dare'}</span> is...
                      </>
                    ) : (
                      <>
                        You challenged {roomState.winner === 'p1' ? roomState.p2Name : roomState.p1Name} with a{' '}
                        <span style={{ color: '#ff1744' }}>{roomState.consequenceType === 'truth' ? 'Truth' : 'Dare'}</span>
                      </>
                    )}
                  </h2>

                  <div className="mt-6 font-body" style={{ color: 'rgba(255,255,255,0.9)', fontSize: '20px', lineHeight: 1.6, minHeight: '80px' }}>
                    <span className={isTyping ? 'typewriter-cursor' : ''}>
                      {displayedPrompt || '\u00A0'}
                    </span>
                  </div>

                  {!isTyping && displayedPrompt && (
                    <div className="mt-8 flex flex-col items-center gap-4" style={{ opacity: 0, animation: 'phaseIn 500ms ease-out forwards' }}>
                      <p className="font-body" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '14px' }}>
                        Complete it, then continue...
                      </p>
                      <button className="glass-btn" onClick={handleResetGame}>
                        Play Again
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Music Player */}
      <MusicPlayer autoPlay={gameStarted} />
    </div>
  );
}
