namespace sap.tictactoe;

using { managed, cuid } from '@sap/cds/common';

entity Sessions : cuid, managed {
    gameMode        : String enum { HumanVsHuman; HumanVsBot } default 'HumanVsHuman';
    bestOf          : Integer default 3;
    status          : String enum { Active; Completed } default 'Active';
    botDifficulty   : String enum { easy; medium; hard } default 'medium';
    playerXScore    : Integer default 0;
    playerOScore    : Integer default 0;
    draws           : Integer default 0;
    currentMatch    : Association to one Matches;
    matches         : Composition of many Matches on matches.session = $self;
}

entity Matches : cuid {
    session      : Association to Sessions;
    matchNumber  : Integer;
    board        : String(9) default '---------';
    turn         : String(1) default 'X';
    winner       : String(1);
    isFinished   : Boolean default false;
    finishedAt   : Timestamp;
}

