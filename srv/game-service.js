const cds = require('@sap/cds');
const axios = require('axios');

module.exports = class GameService extends cds.ApplicationService {
    init() {
        const { Matches, Sessions } = this.entities;

        this.on('createSession', async (req) => {
            const tx = cds.transaction(req);
            const gameMode = req.data.gameMode === 'HumanVsBot' ? 'HumanVsBot' : 'HumanVsHuman';
            const bestOf = [3, 5, 7].includes(req.data.bestOf) ? req.data.bestOf : 3;
            const botDifficulty = ['easy', 'medium', 'hard'].includes(req.data.botDifficulty)
                ? req.data.botDifficulty
                : 'medium';
            const sessionId = cds.utils.uuid();
            const matchId = cds.utils.uuid();

            await tx.run(
                UPDATE(Sessions)
                    .set({ status: 'Completed' })
                    .where({ status: 'Active' })
            );

            await tx.run(
                INSERT.into(Sessions).entries({
                    ID: sessionId,
                    gameMode,
                    bestOf,
                    botDifficulty,
                    status: 'Active',
                    playerXScore: 0,
                    playerOScore: 0,
                    draws: 0
                })
            );

            await tx.run(
                INSERT.into(Matches).entries({
                    ID: matchId,
                    session_ID: sessionId,
                    matchNumber: 1,
                    board: '---------',
                    turn: 'X',
                    isFinished: false
                })
            );
            await tx.run(UPDATE(Sessions).set({ currentMatch_ID: matchId }).where({ ID: sessionId }));

            return tx.run(
                SELECT.one
                    .from(Sessions)
                    .where({ ID: sessionId })
            );
        });

        this.on('startNextMatch', async (req) => {
            const tx = cds.transaction(req);
            const { sessionId } = req.data;

            const session = await tx.run(SELECT.one.from(Sessions).where({ ID: sessionId }));
            if (!session) return req.reject(404, 'Sesión no encontrada');
            if (session.status === 'Completed') return req.reject(400, 'La sesión ya finalizó');

            const currentMatch = session.currentMatch_ID
                ? await tx.run(SELECT.one.from(Matches).where({ ID: session.currentMatch_ID }))
                : null;
            if (currentMatch && !currentMatch.isFinished) {
                return req.reject(400, 'La partida actual no ha terminado');
            }

            const totalMatchesPlayed = await tx.run(
                SELECT.one.from(Matches).columns`count(*) as count`.where({ session_ID: sessionId })
            );
            const nextMatchNumber = Number(totalMatchesPlayed?.count || 0) + 1;
            if (nextMatchNumber > session.bestOf) {
                return req.reject(400, 'No hay más partidas disponibles para esta sesión');
            }

            const matchId = cds.utils.uuid();
            await tx.run(
                INSERT.into(Matches).entries({
                    ID: matchId,
                    session_ID: sessionId,
                    matchNumber: nextMatchNumber,
                    board: '---------',
                    turn: 'X',
                    isFinished: false
                })
            );
            await tx.run(UPDATE(Sessions).set({ currentMatch_ID: matchId }).where({ ID: sessionId }));

            return tx.run(SELECT.one.from(Matches).where({ ID: matchId }));
        });

        this.on('resumeActiveSession', async (req) => {
            const tx = cds.transaction(req);
            const activeSessions = await tx.run(
                SELECT
                    .from(Sessions)
                    .where({ status: 'Active' })
                    .orderBy('modifiedAt desc, createdAt desc')
            );

            if (!activeSessions.length) return null;

            for (const session of activeSessions) {
                if (!session.currentMatch_ID) continue;
                const currentMatch = await tx.run(
                    SELECT.one
                        .from(Matches)
                        .where({ ID: session.currentMatch_ID })
                );
                if (currentMatch && !currentMatch.isFinished) {
                    return session;
                }
            }

            return activeSessions[0];
        });

        this.on('makeMove', async (req) => {
            const tx = cds.transaction(req);
            const { matchId, cellIndex, player } = req.data;
            if (cellIndex < 0 || cellIndex > 8) return req.reject(400, 'Celda inválida');

            let match = await tx.run(SELECT.one.from(Matches).where({ ID: matchId }));
            if (!match) return req.reject(404, 'Partida no encontrada');

            const session = await tx.run(SELECT.one.from(Sessions).where({ ID: match.session_ID }));
            if (!session) return req.reject(404, 'Sesión no encontrada');
            if (session.status === 'Completed') return req.reject(400, 'La sesión ya finalizó');

            const activeSymbol = match.turn;
            if (player && player !== activeSymbol) return req.reject(400, 'No es el turno de ese jugador');
            if (session.gameMode === 'HumanVsBot' && activeSymbol !== 'X') {
                return req.reject(400, 'En modo bot solo puedes jugar con X');
            }

            match = this._applyMove(match, cellIndex, activeSymbol, req);
            await tx.run(
                UPDATE(Matches)
                    .set({
                        board: match.board,
                        turn: match.turn,
                        winner: match.winner,
                        isFinished: match.isFinished,
                        finishedAt: match.finishedAt || null
                    })
                    .where({ ID: match.ID })
            );

            if (match.isFinished) {
                await this._updateSessionScoreAndStatus(tx, session, match);
                return tx.run(SELECT.one.from(Matches).where({ ID: match.ID }));
            }

            if (session.gameMode === 'HumanVsBot' && match.turn === 'O') {
                const botMove = await this._decideBotMove(session.botDifficulty, match.board);
                match = this._applyMove(match, botMove, 'O', req);
                await tx.run(
                    UPDATE(Matches)
                        .set({
                            board: match.board,
                            turn: match.turn,
                            winner: match.winner,
                            isFinished: match.isFinished,
                            finishedAt: match.finishedAt || null
                        })
                        .where({ ID: match.ID })
                );
                if (match.isFinished) {
                    await this._updateSessionScoreAndStatus(tx, session, match);
                }
            }

            return tx.run(SELECT.one.from(Matches).where({ ID: match.ID }));
        });

        return super.init();
    }

    _applyMove(match, index, symbol, req) {
        const board = (match.board || '---------').split('');
        if (match.isFinished) req.reject(400, 'La partida ya finalizó');
        if (board[index] !== '-') req.reject(400, 'Movimiento inválido: celda ocupada');

        board[index] = symbol;
        const boardStr = board.join('');
        const winner = this._checkWinner(boardStr);

        return {
            ...match,
            board: boardStr,
            winner,
            isFinished: Boolean(winner),
            turn: winner ? match.turn : symbol === 'X' ? 'O' : 'X',
            finishedAt: winner ? new Date().toISOString() : null
        };
    }

    async _updateSessionScoreAndStatus(tx, session, match) {
        const patch = {};
        if (match.winner === 'X') patch.playerXScore = (session.playerXScore || 0) + 1;
        else if (match.winner === 'O') patch.playerOScore = (session.playerOScore || 0) + 1;
        else if (match.winner === 'D') patch.draws = (session.draws || 0) + 1;

        const winsNeeded = Math.ceil(session.bestOf / 2);
        const finalX = patch.playerXScore ?? session.playerXScore;
        const finalO = patch.playerOScore ?? session.playerOScore;
        const played = await tx.run(
            SELECT.one.from(this.entities.Matches).columns`count(*) as count`.where({ session_ID: session.ID })
        );
        const playedCount = Number(played?.count || 0);

        if (finalX >= winsNeeded || finalO >= winsNeeded || playedCount >= session.bestOf) {
            patch.status = 'Completed';
        }

        if (Object.keys(patch).length > 0) {
            await tx.run(UPDATE(this.entities.Sessions).set(patch).where({ ID: session.ID }));
        }
    }

    _checkWinner(board) {
        const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
        for (const [a, b, c] of lines) {
            if (board[a] !== '-' && board[a] === board[b] && board[a] === board[c]) return board[a];
        }
        return board.includes('-') ? null : 'D';
    }

    async _decideBotMove(difficulty, board) {
        const available = this._availableMoves(board);
        if (!available.length) return 0;

        const apiMove = await this._tryAiApiMove(board, difficulty, available);
        if (typeof apiMove === 'number' && available.includes(apiMove)) return apiMove;

        if (difficulty === 'easy') return available[Math.floor(Math.random() * available.length)];

        const winningMove = this._findWinningMove(board, 'O');
        if (winningMove !== null) return winningMove;

        if (difficulty === 'hard' || difficulty === 'medium') {
            const blockMove = this._findWinningMove(board, 'X');
            if (blockMove !== null) return blockMove;
            if (available.includes(4)) return 4;
            const corners = [0, 2, 6, 8].filter((i) => available.includes(i));
            if (corners.length) return corners[Math.floor(Math.random() * corners.length)];
        }

        return available[Math.floor(Math.random() * available.length)];
    }

    async _tryAiApiMove(board, difficulty, availableMoves) {
        const apiUrl = process.env.AI_API_URL;
        const apiKey = process.env.AI_API_KEY;
        const model = process.env.AI_MODEL || 'gpt-4o-mini';

        if (!apiUrl || !apiKey) return null;

        const prompt = [
            'You are a tic-tac-toe move generator.',
            `Board: ${board} (\"-\" means empty).`,
            `Difficulty: ${difficulty}.`,
            `Allowed moves: ${availableMoves.join(',')}.`,
            'Return only one integer index from 0 to 8.'
        ].join(' ');

        try {
            const response = await axios.post(
                apiUrl,
                {
                    model,
                    messages: [{ role: 'user', content: prompt }],
                    temperature: difficulty === 'hard' ? 0.1 : 0.5
                },
                {
                    headers: {
                        Authorization: `Bearer ${apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    timeout: 6000
                }
            );

            const content = response?.data?.choices?.[0]?.message?.content ?? '';
            const parsed = Number(String(content).trim().match(/[0-8]/)?.[0]);
            return Number.isInteger(parsed) ? parsed : null;
        } catch (_err) {
            return null;
        }
    }

    _availableMoves(board) {
        const moves = [];
        for (let index = 0; index < board.length; index += 1) {
            if (board[index] === '-') moves.push(index);
        }
        return moves;
    }

    _findWinningMove(board, symbol) {
        const available = this._availableMoves(board);
        for (const index of available) {
            const probe = board.split('');
            probe[index] = symbol;
            if (this._checkWinner(probe.join('')) === symbol) return index;
        }
        return null;
    }
};