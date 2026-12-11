'use strict';
// 本地 Ollama 翻译：标题中英互译，带缓存与模型降级
const axios = require('axios');

class OllamaTranslationService {
  constructor(opts = {}) {
    this.baseURL = opts.baseURL || 'http://127.0.0.1:11434';
    this.models = {
      primary: 'lfm2.5:latest',      // 主翻译模型
      fallback: 'deepseek-r1:1.5b',  // 备用模型
      fast: 'gemma3:1b'              // 快速模型
    };
    this.model = this.models.primary;
    this.isAvailable = false;
    this.cache = new Map();
    this.maxCacheSize = 500;
  }

  // 检查 Ollama 是否可用
  async checkAvailability() {
    try {
      const response = await axios.get(`${this.baseURL}/api/tags`, {
        timeout: 3000
      });
      
      if (response.data && response.data.models) {
        const modelNames = response.data.models.map(m => m.name);
        console.log('可用模型:', modelNames);
        
        // 检查主模型是否存在
        if (modelNames.includes(this.models.primary)) {
          this.model = this.models.primary;
          this.isAvailable = true;
          console.log(`使用主翻译模型: ${this.model}`);
          return true;
        }
        
        // 检查备用模型
        if (modelNames.includes(this.models.fallback)) {
          this.model = this.models.fallback;
          this.isAvailable = true;
          console.log(`使用备用翻译模型: ${this.model}`);
          return true;
        }
        
        // 检查快速模型
        if (modelNames.includes(this.models.fast)) {
          this.model = this.models.fast;
          this.isAvailable = true;
          console.log(`使用快速翻译模型: ${this.model}`);
          return true;
        }
        
        console.log('没有找到合适的翻译模型');
        this.isAvailable = false;
        return false;
      }
      
      return false;
    } catch (error) {
      console.log('Ollama 服务不可用:', error.message);
      this.isAvailable = false;
      return false;
    }
  }

  // 切换模型
  switchModel(modelName) {
    if (modelName && this.models[modelName]) {
      this.model = this.models[modelName];
      console.log(`切换到模型: ${this.model}`);
      return true;
    }
    return false;
  }

  // 翻译文本（优化版）
  async translate(text, targetLang = null) {
    if (!text || text.trim().length === 0) {
      return '';
    }

    // 检查 Ollama 可用性
    if (!this.isAvailable) {
      await this.checkAvailability();
      if (!this.isAvailable) {
        return this.fallbackTranslate(text);
      }
    }

    const sourceLang = this.detectLanguage(text);
    const target = targetLang || (sourceLang === 'zh' ? 'en' : 'zh');

    // 检查缓存
    const cacheKey = `${this.model}_${sourceLang}_${target}_${text.substring(0, 200)}`;
    if (this.cache.has(cacheKey)) {
      console.log('命中缓存');
      return this.cache.get(cacheKey);
    }

    try {
      let translated = '';
      
      // 尝试主模型
      try {
        translated = await this.callOllamaTranslate(text, sourceLang, target, this.model);
      } catch (primaryError) {
        console.log(`主模型 ${this.model} 失败，尝试备用模型`);
        
        // 切换到备用模型
        if (this.model !== this.models.fallback) {
          this.model = this.models.fallback;
          translated = await this.callOllamaTranslate(text, sourceLang, target, this.model);
        } else {
          throw primaryError;
        }
      }
      
      // 缓存结果
      this.addToCache(cacheKey, translated);
      
      return translated;
    } catch (error) {
      console.error('Ollama 翻译失败:', error.message);
      return this.fallbackTranslate(text);
    }
  }

  // 调用 Ollama 翻译（优化版）
  async callOllamaTranslate(text, sourceLang, targetLang, model) {
    const sourceName = sourceLang === 'zh' ? '中文' : '英文';
    const targetName = targetLang === 'zh' ? '中文' : '英文';
    
    const prompt = `请将以下${sourceName}文本翻译成${targetName}。

规则：
1. 只输出翻译结果，不要添加任何解释
2. 保持专业术语准确
3. 如果是技术论文标题，保持学术风格
4. 保持专有名词（如模型名、框架名）不翻译

待翻译文本：
${text}

翻译结果：`;

    const response = await axios.post(
      `${this.baseURL}/api/generate`,
      {
        model: model,
        prompt: prompt,
        stream: false,
        options: {
          temperature: 0.3,
          max_tokens: 200,
          top_p: 0.9
        }
      },
      {
        timeout: 60000 // 60秒超时（大模型可能需要更长时间）
      }
    );

    if (response.data && response.data.response) {
      let translated = response.data.response.trim();
      
      // 清理可能的思考过程（如果模型输出包含 thinking）
      if (translated.includes('thinking')) {
        const lines = translated.split('\n');
        translated = lines.filter(line => !line.includes('thinking')).join('\n').trim();
      }
      
      return translated;
    }
    
    throw new Error('Ollama 返回格式错误');
  }

  /* ---------- 原文件缺失的辅助方法 ---------- */

  detectLanguage(text) {
    return /[\u4e00-\u9fa5]/.test(String(text || '')) ? 'zh' : 'en';
  }

  /** 本地模型不可用时降级为空串，由调用方提示"翻译不可用" */
  fallbackTranslate() {
    return '';
  }

  addToCache(key, value) {
    if (!value) return;
    if (this.cache.size >= this.maxCacheSize) {
      const first = this.cache.keys().next();
      if (!first.done) this.cache.delete(first.value);
    }
    this.cache.set(key, value);
  }
}

module.exports = OllamaTranslationService;