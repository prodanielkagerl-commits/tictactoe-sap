sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/Sorter"
], function (Controller, JSONModel, MessageToast, Filter, FilterOperator, Sorter) {
    "use strict";

    return Controller.extend("tictactoe.controller.Main", {
        // Inicializa el estado local de la vista y trata de recuperar una sesión activa.
        onInit: async function () {
            const viewModel = new JSONModel({
                gameMode: "HumanVsHuman",
                bestOf: "3",
                botDifficulty: "medium",
                isBotMode: false,
                sessionId: "",
                currentMatchId: "",
                board: ["", "", "", "", "", "", "", "", ""],
                turn: "X",
                winner: "",
                scoreX: 0,
                scoreO: 0,
                draws: 0,
                matchNumber: 1,
                statusText: "Sin sesión activa",
                canStartNextMatch: false,
                isBoardEnabled: false,
                matchHistory: [],
                sessionHistory: []
            });
            this.getView().setModel(viewModel, "view");
            await this._resumeSession();
            await this._loadSessionHistory();
        },

        // Cambia visibilidad/opciones de dificultad cuando el usuario selecciona modo contra bot.
        onModeChange: function (event) {
            const mode = event.getSource().getSelectedKey();
            this._set("/isBotMode", mode === "HumanVsBot");
        },

        // Crea una nueva sesión en backend con configuración actual (modo, serie y dificultad).
        onCreateSession: async function () {
            const model = this.getView().getModel();
            const gameMode = this._get("/gameMode");
            const bestOf = Number(this._get("/bestOf"));
            const botDifficulty = this._get("/botDifficulty");

            try {
                const action = model.bindContext("/createSession(...)");
                action.setParameter("gameMode", gameMode);
                action.setParameter("bestOf", bestOf);
                action.setParameter("botDifficulty", botDifficulty);
                await action.execute();
                const session = action.getBoundContext().getObject();

                this._set("/sessionId", session.ID);
                this._set("/scoreX", session.playerXScore || 0);
                this._set("/scoreO", session.playerOScore || 0);
                this._set("/draws", session.draws || 0);
                this._set("/statusText", `Sesión activa (${gameMode})`);

                await this._loadCurrentMatch(session.ID);
                await this._loadSessionHistory();
                MessageToast.show("Sesión creada");
            } catch (error) {
                MessageToast.show(this._formatError(error));
            }
        },

        // Maneja clic en celda: valida jugada localmente y delega reglas/resultado al backend.
        onCellPress: async function (event) {
            const matchId = this._get("/currentMatchId");
            if (!matchId) return;

            const index = Number(event.getSource().data("index"));
            const board = this._get("/board");
            if (board[index]) return;

            const player = this._get("/turn");
            if (this._get("/gameMode") === "HumanVsBot" && player !== "X") return;

            const model = this.getView().getModel();
            try {
                const action = model.bindContext("/makeMove(...)");
                action.setParameter("matchId", matchId);
                action.setParameter("cellIndex", index);
                action.setParameter("player", player);
                await action.execute();
                const match = action.getBoundContext().getObject();
                await this._applyMatchState(match);
                await this._refreshSessionScore();
            } catch (error) {
                MessageToast.show(this._formatError(error));
            }
        },

        // Inicia la siguiente partida dentro de la serie activa (best-of).
        onStartNextMatch: async function () {
            const sessionId = this._get("/sessionId");
            if (!sessionId) return;

            try {
                const action = this.getView().getModel().bindContext("/startNextMatch(...)");
                action.setParameter("sessionId", sessionId);
                await action.execute();
                const match = action.getBoundContext().getObject();
                await this._applyMatchState(match);
                this._set("/statusText", "Nueva partida iniciada");
                MessageToast.show("Partida iniciada");
            } catch (error) {
                MessageToast.show(this._formatError(error));
            }
        },

        // Permite al usuario reintentar recuperar la sesión activa manualmente desde un botón.
        onResumeActiveSession: async function () {
            await this._resumeSession();
            if (this._get("/sessionId")) {
                MessageToast.show("Sesión activa reanudada");
            } else {
                MessageToast.show("No hay sesión activa para reanudar");
            }
        },

        // Reanuda una sesión activa seleccionada desde el historial.
        onSessionHistoryPress: async function (event) {
            const context = event.getSource().getBindingContext("view");
            const selected = context?.getObject();
            if (!selected?.sessionId) return;

            if (selected.status !== "Active") {
                MessageToast.show("Esa sesión ya está finalizada");
                return;
            }

            this._set("/sessionId", selected.sessionId);
            this._set("/gameMode", selected.gameMode);
            this._set("/bestOf", String(selected.bestOf));
            this._set("/botDifficulty", selected.botDifficulty || "medium");
            this._set("/isBotMode", selected.gameMode === "HumanVsBot");
            this._set("/scoreX", selected.playerXScore || 0);
            this._set("/scoreO", selected.playerOScore || 0);
            this._set("/draws", selected.draws || 0);
            this._set("/statusText", "Sesión activa recuperada desde historial");

            if (selected.currentMatchId) {
                await this._loadMatchById(selected.currentMatchId, selected.sessionId);
            } else {
                await this._loadCurrentMatch(selected.sessionId);
            }
            MessageToast.show("Sesión reanudada");
        },

        // Recupera la sesión activa al abrir/refrescar la app para continuar donde quedó.
        _resumeSession: async function () {
            const model = this.getView().getModel();
            try {
                const action = model.bindContext("/resumeActiveSession(...)");
                await action.execute();
                const session = action.getBoundContext().getObject();
                if (!session || !session.ID) return;

                this._set("/sessionId", session.ID);
                this._set("/gameMode", session.gameMode);
                this._set("/bestOf", String(session.bestOf));
                this._set("/botDifficulty", session.botDifficulty || "medium");
                this._set("/isBotMode", session.gameMode === "HumanVsBot");
                this._set("/scoreX", session.playerXScore || 0);
                this._set("/scoreO", session.playerOScore || 0);
                this._set("/draws", session.draws || 0);
                this._set("/statusText", "Sesión activa recuperada");

                if (session.currentMatch_ID) {
                    await this._loadMatchById(session.currentMatch_ID, session.ID);
                } else {
                    await this._loadCurrentMatch(session.ID);
                }
            } catch (_error) {
                this._set("/statusText", "Sin sesión activa");
            }
        },

        // Carga una partida específica por ID (usada al reanudar sesión tras refresh).
        _loadMatchById: async function (matchId, sessionId) {
            const model = this.getView().getModel();
            const listBinding = model.bindList(
                "/Matches",
                null,
                null,
                [new Filter("ID", FilterOperator.EQ, matchId)]
            );
            const contexts = await listBinding.requestContexts(0, 1);
            if (!contexts.length) {
                await this._loadCurrentMatch(sessionId);
                return;
            }
            await this._applyMatchState(contexts[0].getObject());
            await this._loadMatchHistory(sessionId);
        },

        // Carga el último match de la sesión para pintar tablero y estado actual.
        _loadCurrentMatch: async function (sessionId) {
            const model = this.getView().getModel();
            const listBinding = model.bindList(
                "/Matches",
                null,
                [new Sorter("matchNumber", true)],
                [new Filter("session_ID", FilterOperator.EQ, sessionId)]
            );
            const contexts = await listBinding.requestContexts(0, 1);
            if (!contexts.length) {
                this._set("/board", ["", "", "", "", "", "", "", "", ""]);
                this._set("/isBoardEnabled", false);
                return;
            }
            await this._applyMatchState(contexts[0].getObject());
            await this._loadMatchHistory(sessionId);
        },

        // Sincroniza el estado visual del tablero según respuesta del backend.
        _applyMatchState: async function (match) {
            this._set("/currentMatchId", match.ID);
            this._set("/board", match.board.split("").map(function (v) { return v === "-" ? "" : v; }));
            this._set("/turn", match.turn);
            this._set("/winner", match.winner || "");
            this._set("/matchNumber", match.matchNumber || 1);

            if (match.isFinished) {
                const winnerText = match.winner === "D" ? "Empate" : `Ganador: ${match.winner}`;
                this._set("/statusText", `Partida finalizada - ${winnerText}`);
                this._set("/isBoardEnabled", false);
                await this._refreshSessionScore();
                await this._evaluateNextMatchAvailability();
            } else {
                this._set("/statusText", `Turno de ${match.turn}`);
                this._set("/isBoardEnabled", true);
                this._set("/canStartNextMatch", false);
            }
        },

        // Habilita o bloquea "Siguiente partida" según estado de sesión y matches jugados.
        _evaluateNextMatchAvailability: async function () {
            const session = await this._readCurrentSession();
            if (!session) return;

            const matchesPlayed = await this._countMatches(session.ID);
            const canContinue = session.status === "Active" && matchesPlayed < session.bestOf;
            this._set("/canStartNextMatch", canContinue);
            await this._loadMatchHistory(session.ID);
            await this._loadSessionHistory();
        },

        // Refresca marcador de sesión (X/O/empates) y bloquea UI al completarse la serie.
        _refreshSessionScore: async function () {
            const session = await this._readCurrentSession();
            if (!session) return;
            this._set("/scoreX", session.playerXScore || 0);
            this._set("/scoreO", session.playerOScore || 0);
            this._set("/draws", session.draws || 0);

            if (session.status === "Completed") {
                this._set("/statusText", "Sesión finalizada");
                this._set("/isBoardEnabled", false);
                this._set("/canStartNextMatch", false);
            }
        },

        // Lee la sesión actual desde OData para tener estado consistente con backend.
        _readCurrentSession: async function () {
            const sessionId = this._get("/sessionId");
            if (!sessionId) return null;

            const model = this.getView().getModel();
            const binding = model.bindList(
                "/Sessions",
                null,
                null,
                [new Filter("ID", FilterOperator.EQ, sessionId)]
            );
            const contexts = await binding.requestContexts(0, 1);
            return contexts.length ? contexts[0].getObject() : null;
        },

        // Arma historial textual de partidas de la sesión visible en la UI.
        _loadMatchHistory: async function (sessionId) {
            const model = this.getView().getModel();
            const binding = model.bindList(
                "/Matches",
                null,
                [new Sorter("matchNumber", false)],
                [new Filter("session_ID", FilterOperator.EQ, sessionId)]
            );
            const contexts = await binding.requestContexts(0, 30);
            const history = contexts.map(function (ctx) {
                const match = ctx.getObject();
                const result = match.winner ? (match.winner === "D" ? "Empate" : `Ganó ${match.winner}`) : "En curso";
                return {
                    title: `Partida ${match.matchNumber}`,
                    description: result
                };
            });
            this._set("/matchHistory", history);
        },

        // Carga historial de sesiones para contexto y trazabilidad de resultados.
        _loadSessionHistory: async function () {
            const model = this.getView().getModel();
            const binding = model.bindList("/Sessions", null, [new Sorter("createdAt", true)]);
            const contexts = await binding.requestContexts(0, 30);
            const list = contexts.map(function (ctx) {
                const session = ctx.getObject();
                return {
                    sessionId: session.ID,
                    currentMatchId: session.currentMatch_ID,
                    status: session.status,
                    gameMode: session.gameMode,
                    bestOf: session.bestOf,
                    botDifficulty: session.botDifficulty,
                    playerXScore: session.playerXScore || 0,
                    playerOScore: session.playerOScore || 0,
                    draws: session.draws || 0,
                    title: `${session.gameMode} | ${session.status}`,
                    intro: `Best of ${session.bestOf}${session.status === "Active" ? " | Reanudable" : ""}`,
                    number: `${session.playerXScore || 0}-${session.playerOScore || 0}`,
                    numberUnit: "X-O"
                };
            });
            this._set("/sessionHistory", list);
        },

        // Cuenta partidas jugadas de una sesión para lógica de disponibilidad (best-of).
        _countMatches: async function (sessionId) {
            const model = this.getView().getModel();
            const binding = model.bindList(
                "/Matches",
                null,
                null,
                [new Filter("session_ID", FilterOperator.EQ, sessionId)]
            );
            const contexts = await binding.requestContexts(0, 100);
            return contexts.length;
        },

        // Helper: escribe una propiedad del modelo local de vista.
        _set: function (path, value) {
            this.getView().getModel("view").setProperty(path, value);
        },

        // Helper: lee una propiedad del modelo local de vista.
        _get: function (path) {
            return this.getView().getModel("view").getProperty(path);
        },

        // Normaliza mensajes de error para mostrarlos de forma breve en toast.
        _formatError: function (error) {
            const message = error?.message || "Error inesperado";
            return message.length > 180 ? `${message.slice(0, 180)}...` : message;
        }
    });
});
