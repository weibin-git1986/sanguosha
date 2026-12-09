import { HERO_DATABASE } from '../config/heroes.js';
import { t } from '../i18n.js';

export class RoomHandler {
    constructor(io, roomManager, gameEngine) {
        this.io = io;
        this.roomManager = roomManager;
        this.gameEngine = gameEngine;
        this.TOTAL_HEROES = Object.keys(HERO_DATABASE).length;
    }

    handleCreateRoom(socket, data) {
        try {
            const existingRoomId = this.roomManager.playerRooms.get(socket.id);
            if (existingRoomId) {
                const existingRoom = this.roomManager.getRoom(existingRoomId);
                if (existingRoom) {
                    socket.emit('room_created', {
                        success: true,
                        room: existingRoom.toJSON(),
                        playerId: socket.id,
                        message: t('room.alreadyIn')
                    });
                    return;
                }
                this.roomManager.playerRooms.delete(socket.id);
            }

            const options = data.options || {
                gameMode: data.gameMode || 'free',
                maxPlayers: data.maxPlayers || 8,
                playerCount: data.playerCount || data.maxPlayers || 8,
                isDualHeroMode: data.isDualHeroMode || false,
                dualHeroSubMode: data.dualHeroSubMode || null
            };

            const playerCount = options.playerCount || 5;
            let heroSelectCount = options.heroSelectCount || 6;
            const maxHeroSelectCount = Math.floor(this.TOTAL_HEROES / playerCount);

            if (heroSelectCount > maxHeroSelectCount) {
                heroSelectCount = maxHeroSelectCount;
            }

            options.heroSelectCount = heroSelectCount;

            const room = this.roomManager.createRoom(socket.id, options);

            const playerResult = room.addPlayer(socket.id, {
                name: data.playerName || '房主',
                heroKey: data.heroKey || null
            });

            if (playerResult.success) {
                this.roomManager.playerRooms.set(socket.id, room.id);
            }

            socket.join(room.id);
            socket.emit('room_created', {
                success: true,
                room: room.toJSON(),
                playerId: socket.id
            });

            this.io.to(room.id).emit('room_update', {
                room: room.toJSON()
            });

            console.log(`[RoomHandler] Room created: ${room.id} by ${socket.id} with ${room.getPlayerCount()} players`);
        } catch (error) {
            console.error('[RoomHandler] Create room error:', error);
            socket.emit('room_error', {
                code: 'CREATE_ROOM_ERROR',
                message: error.message
            });
        }
    }

    handleJoinRoom(socket, data) {
        try {
            const existingRoomId = this.roomManager.playerRooms.get(socket.id);
            if (existingRoomId) {
                const existingRoom = this.roomManager.getRoom(existingRoomId);
                if (existingRoom) {
                    socket.emit('room_joined', {
                        success: true,
                        room: existingRoom.toJSON(),
                        playerId: socket.id,
                        message: t('room.alreadyIn')
                    });
                    return;
                }
                this.roomManager.playerRooms.delete(socket.id);
            }

            const { roomId, password, playerInfo } = data;

            const result = this.roomManager.addPlayerToRoom(roomId, socket.id, playerInfo || {});

            if (!result.success) {
                socket.emit('room_error', {
                    code: 'JOIN_ROOM_ERROR',
                    message: result.error
                });
                return;
            }

            const room = this.roomManager.getRoom(roomId);
            socket.join(roomId);

            socket.emit('room_joined', {
                success: true,
                room: room.toJSON(),
                playerId: socket.id
            });

            socket.to(roomId).emit('player_joined', {
                player: result.player,
                room: room.toJSON()
            });

            console.log(`[RoomHandler] Player ${socket.id} joined room ${roomId}`);
        } catch (error) {
            console.error('[RoomHandler] Join room error:', error);
            socket.emit('room_error', {
                code: 'JOIN_ROOM_ERROR',
                message: error.message
            });
        }
    }

    handleLeaveRoom(socket, data) {
        try {
            const roomId = this.roomManager.playerRooms.get(socket.id);
            if (!roomId) return;

            const room = this.roomManager.getRoom(roomId);
            const playerCountBefore = room ? room.getPlayerCount() : 0;

            this.roomManager.removePlayerFromRoom(socket.id);

            socket.leave(roomId);

            socket.emit('room_left', {
                success: true,
                roomId
            });

            if (room) {
                this.io.to(roomId).emit('player_left', {
                    playerId: socket.id,
                    room: room.toJSON()
                });

                if (room.getPlayerCount() === 0) {
                    this.roomManager.removeRoom(roomId);
                } else if (room.hostId === socket.id) {
                    const players = room.getPlayers();
                    if (players.length > 0) {
                        room.hostId = players[0].id;
                        this.io.to(roomId).emit('host_transfer', {
                            newHostId: room.hostId,
                            room: room.toJSON()
                        });
                    }
                }
            }

            console.log(`[RoomHandler] Player ${socket.id} left room ${roomId}`);
        } catch (error) {
            console.error('[RoomHandler] Leave room error:', error);
            socket.emit('room_error', {
                code: 'LEAVE_ROOM_ERROR',
                message: error.message
            });
        }
    }

    handlePlayerReady(socket, data) {
        try {
            const room = this.roomManager.findRoomByPlayer(socket.id);
            if (!room) {
                socket.emit('room_error', {
                    code: 'NOT_IN_ROOM',
                    message: t('room.notInRoom')
                });
                return;
            }

            const { ready } = data;
            room.setPlayerReady(socket.id, ready);

            this.io.to(room.id).emit('player_ready', {
                playerId: socket.id,
                ready,
                room: room.toJSON()
            });

            if (room.areAllPlayersReady()) {
                this.io.to(room.id).emit('all_ready', {
                    room: room.toJSON()
                });
            }

            console.log(`[RoomHandler] Player ${socket.id} ready: ${ready}`);
        } catch (error) {
            console.error('[RoomHandler] Player ready error:', error);
            socket.emit('room_error', {
                code: 'READY_ERROR',
                message: error.message
            });
        }
    }

    handleKickPlayer(socket, data) {
        try {
            const { roomId, playerId } = data;
            const room = this.roomManager.getRoom(roomId);

            if (!room) {
                socket.emit('player_kicked', {
                    success: false,
                    message: t('room.notFound')
                });
                return;
            }

            if (room.hostId !== socket.id) {
                socket.emit('player_kicked', {
                    success: false,
                    message: t('room.hostOnly')
                });
                return;
            }

            if (playerId === socket.id) {
                socket.emit('player_kicked', {
                    success: false,
                    message: t('room.cannotKickSelf')
                });
                return;
            }

            const playerSocket = this.io.sockets.sockets.get(playerId);
            if (playerSocket) {
                this.roomManager.removePlayerFromRoom(playerId);
                playerSocket.leave(roomId);
                playerSocket.emit('room_left', {
                    success: true,
                    roomId,
                    reason: 'kicked'
                });
                playerSocket.emit('kicked', {
                    message: '你被房主踢出了房间'
                });

                this.io.to(roomId).emit('player_left', {
                    playerId: playerId,
                    room: room.toJSON(),
                    kicked: true
                });
            }

            socket.emit('player_kicked', {
                success: true
            });

            console.log(`[RoomHandler] Player ${playerId} was kicked from room ${roomId}`);
        } catch (error) {
            console.error('[RoomHandler] Kick player error:', error);
            socket.emit('player_kicked', {
                success: false,
                message: error.message
            });
        }
    }

    handleAddAI(socket, data) {
        try {
            const { roomId, count = 1 } = data;
            const room = this.roomManager.getRoom(roomId);

            if (!room) {
                socket.emit('ai_added', {
                    success: false,
                    message: t('room.notFound')
                });
                return;
            }

            if (room.hostId !== socket.id) {
                socket.emit('ai_added', {
                    success: false,
                    message: t('room.hostOnly')
                });
                return;
            }

            // 防御性默认值
            if (!Number.isInteger(count) || count <= 0) {
                socket.emit('ai_added', {
                    success: false,
                    message: t('room.aiCountInvalid')
                });
                return;
            }

            const opts = room.options || {};
            const playerCount = opts.playerCount ?? 5;
            const maxPlayers = opts.maxPlayers ?? 8;
            const neededPlayers = Math.max(0, playerCount - room.getPlayerCount());
            const actualCount = Math.min(count, neededPlayers, maxPlayers - room.getPlayerCount());

            if (actualCount <= 0) {
                socket.emit('ai_added', {
                    success: false,
                    message: t('room.full')
                });
                return;
            }

            room.fillWithAI(actualCount);

            this.io.to(roomId).emit('ai_added', {
                success: true,
                count: actualCount,
                room: room.toJSON()
            });

            this.io.to(roomId).emit('room_update', {
                room: room.toJSON()
            });

            console.log(`[RoomHandler] Added ${actualCount} AI players to room ${roomId}`);
        } catch (error) {
            console.error('[RoomHandler] Add AI error:', error);
            socket.emit('ai_added', {
                success: false,
                message: error.message
            });
        }
    }

    handleSetRoomOptions(socket, data) {
        try {
            const { roomId, options } = data;
            const room = this.roomManager.getRoom(roomId);

            if (!room) {
                socket.emit('room_options_updated', {
                    success: false,
                    message: t('room.notFound')
                });
                return;
            }

            if (room.hostId !== socket.id) {
                socket.emit('room_options_updated', {
                    success: false,
                    message: t('room.hostOnly')
                });
                return;
            }

            Object.assign(room.options, options);

            this.io.to(roomId).emit('room_options_updated', {
                success: true,
                room: room.toJSON()
            });

            console.log(`[RoomHandler] Room ${roomId} options updated`);
        } catch (error) {
            console.error('[RoomHandler] Set room options error:', error);
            socket.emit('room_options_updated', {
                success: false,
                message: error.message
            });
        }
    }

    handleDisconnect(socket) {
        try {
            const roomId = this.roomManager.playerRooms.get(socket.id);
            if (!roomId) return;

            const room = this.roomManager.getRoom(roomId);

            if (room && room.state === 'playing') {
                const player = room.getPlayer(socket.id);
                if (player) {
                    player.isConnected = false;
                }

                this.io.to(roomId).emit('player_disconnect', {
                    playerId: socket.id,
                    playerName: player ? (player.nickname || player.username || socket.id) : socket.id,
                    room: room.toJSON()
                });

                // 保留 playerRooms 映射：socket.io 连接恢复（connectionStateRecovery）后
                // 仍使用同一 socket.id，需要据此找回房间并取消 AI 托管
                console.log(`[RoomHandler] Player ${socket.id} disconnected during game (kept in room for AI takeover)`);
                return;
            }

            const leavingPlayer = room ? room.getPlayer(socket.id) : null;
            const leavingName = leavingPlayer ? (leavingPlayer.nickname || leavingPlayer.username || socket.id) : socket.id;
            this.roomManager.removePlayerFromRoom(socket.id);

            if (room) {
                this.io.to(roomId).emit('player_disconnect', {
                    playerId: socket.id,
                    playerName: leavingName,
                    room: room.toJSON()
                });

                if (room.getPlayerCount() === 0) {
                    this.roomManager.removeRoom(roomId);
                    console.log(`[RoomHandler] Room ${roomId} deleted (empty)`);
                } else {
                    if (room.hostId === socket.id) {
                        const players = room.getPlayers();
                        if (players.length > 0) {
                            room.hostId = players[0].id;
                            this.io.to(roomId).emit('host_transfer', {
                                newHostId: room.hostId,
                                room: room.toJSON()
                            });
                        }
                    }
                }
            }

            console.log(`[RoomHandler] Player ${socket.id} disconnected`);
        } catch (error) {
            console.error('[RoomHandler] Disconnect error:', error);
        }
    }
}