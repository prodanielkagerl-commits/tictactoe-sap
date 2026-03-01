using { sap.tictactoe as my } from '../db/schema';

service GameService {
    entity Sessions as projection on my.Sessions;
    entity Matches as projection on my.Matches;

    action createSession(gameMode: String, bestOf: Integer, botDifficulty: String) returns Sessions;
    action startNextMatch(sessionId: UUID) returns Matches;
    action makeMove(matchId: UUID, cellIndex: Integer, player: String) returns Matches;
    action resumeActiveSession() returns Sessions;
}
