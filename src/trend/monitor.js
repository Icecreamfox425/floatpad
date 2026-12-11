'use strict';
/**
 * 联网状态监测：DNS 探测多个主机，任一成功即视为在线
 * 只在状态翻转时发事件，避免重复触发采集。
 */
const { EventEmitter } = require('events');
const dns = require('dns').promises;

const DEFAULT_HOSTS = ['www.baidu.com', 'github.com', 'www.qq.com'];

class NetworkMonitor extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.interval = opts.interval || 15000;
    this.hosts = opts.hosts || DEFAULT_HOSTS;
    this.timeout = opts.timeout || 4000;
    this.isOnline = false;
    this.checkedAt = 0;
    this.timer = null;
    this.checking = false;
  }

  async probe(host) {
    let t;
    const timer = new Promise((_, rej) => {
      t = setTimeout(() => rej(new Error('dns timeout')), this.timeout);
    });
    try {
      return await Promise.race([dns.lookup(host), timer]);
    } finally {
      clearTimeout(t);
    }
  }

  async check() {
    if (this.checking) return this.isOnline;
    this.checking = true;
    try {
      const results = await Promise.allSettled(this.hosts.map((h) => this.probe(h)));
      const online = results.some((r) => r.status === 'fulfilled');
      this.checkedAt = Date.now();
      if (online !== this.isOnline) {
        this.isOnline = online;
        this.emit(online ? 'online' : 'offline');
      }
      return online;
    } finally {
      this.checking = false;
    }
  }

  start() {
    if (this.timer) return;
    this.check();
    this.timer = setInterval(() => this.check(), this.interval);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  status() {
    return { online: this.isOnline, checkedAt: this.checkedAt };
  }
}

module.exports = NetworkMonitor;
