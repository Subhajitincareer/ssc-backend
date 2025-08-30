// server.js - Full code with proper CORS headers on all endpoints
import express from 'express';
import axios from 'axios';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import rateLimit from 'express-rate-limit';
import NodeCache from 'node-cache';
import compression from 'compression';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// CORS: allow requests from frontend domain
const corsOptions = {
    origin: [
        'https://ssc-group-d.vercel.app',
        'http://localhost:3000',
        'http://127.0.0.1:3000'
    ],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
    credentials: true,
    optionsSuccessStatus: 200
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Security middleware
app.use(helmet());
app.use(compression());

// Logging
if (NODE_ENV === 'development') {
    app.use(morgan('dev'));
} else {
    app.use(morgan('combined'));
}

// Body parser
app.use(express.json({ limit: '10mb' }));

// Rate limiter for story
const storyLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 25,
    message: { error: 'Too many requests. Please try again later.' }
});
app.use('/story', storyLimiter);

// Cache
const cache = new NodeCache({ stdTTL: 1800 });

// Environment variables
const DEFAULT_GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!DEFAULT_GEMINI_API_KEY && NODE_ENV === 'production') {
    console.error('❌ GEMINI_API_KEY missing in production');
    process.exit(1);
}

// Health check
app.get('/health', (req, res) => {
    res.json({
        status: 'OK',
        timestamp: new Date().toISOString(),
        environment: NODE_ENV
    });
});

// Story (GET)
app.get('/story', async (req, res) => {
    const { word, apiKey, wordCount } = req.query;
    if (!word) return res.status(400).json({ error: 'Word is required!' });

    const key = apiKey || DEFAULT_GEMINI_API_KEY;
    const count = wordCount || '200';
    let maxTokens = count === '500' ? 750 : count === '1000' ? 1500 : 350;

    const cacheKey = `story:${word.toLowerCase()}:${count}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json({ ...cached, cached: true });

    try {
        const prompt = `তুমি ছোটদের জন্য বাংলা মজার গল্প লেখো। "${word}" নিয়ে একটা ছোট্ট মজার গল্প ও শিক্ষণীয় বার্তা লেখো, ঠিক ${count} শব্দের মধ্যে।`;
        const apiRes = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${key}`,
            {
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { maxOutputTokens: maxTokens, temperature: 0.8 }
            },
            { headers: { 'Content-Type': 'application/json' }, timeout: 30000 }
        );
        const data = {
            ...apiRes.data,
            usedApiKey: apiKey ? 'user' : 'default',
            wordCount: count,
            cached: false
        };
        cache.set(cacheKey, data);
        res.json(data);
    } catch (err) {
        console.error('Story API Error:', err.message);
        res.status(500).json({ error: 'Story generation failed', details: err.message });
    }
});

// Story (POST)
app.post('/story', async (req, res) => {
    const { word, category = 'adventure', length = 'medium', ageGroup = 'family', theme = '', customPrompt = '', apiKey } = req.body;
    if (!word) return res.status(400).json({ error: 'Word is required!' });

    const key = apiKey || DEFAULT_GEMINI_API_KEY;
    if (!key) return res.status(500).json({ error: 'API key missing' });

    const prompts = {
        short: 800,
        medium: 1500,
        long: 2500
    };
    const maxTokens = prompts[length] || prompts.medium;
    const prompt = `${customPrompt || `Write a fun Bengali story for kids about "${word}".`} Length: ${length}. Theme: ${theme}. Category: ${category}. Age group: ${ageGroup}.`;

    try {
        const apiRes = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${key}`,
            { contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens, temperature: 0.8 } },
            { headers: { 'Content-Type': 'application/json' }, timeout: 60000 }
        );
        res.json({ success: true, story: apiRes.data });
    } catch (err) {
        console.error('Enhanced Story Error:', err.message);
        res.status(500).json({ error: 'Story generation failed', details: err.message });
    }
});

// Story categories
app.get('/story/categories', (req, res) => {
    res.json({
        categories: ['adventure', 'fairy-tale', 'moral', 'funny', 'mystery', 'friendship', 'family', 'nature', 'historical', 'science'],
        lengths: ['short', 'medium', 'long'],
        ageGroups: ['kids', 'teens', 'adults', 'family']
    });
});

// Mock test subjects
app.get('/mock-test/subjects', (req, res) => {
    res.json({
        subjects: ['mixed', 'gk', 'math', 'current-affairs', 'bengali', 'english']
    });
});

// Mock test generator
app.post('/mock-test', async (req, res) => {
    const { subject = 'mixed', difficulty = 'medium', questionCount = 10, apiKey } = req.body;
    const key = apiKey || DEFAULT_GEMINI_API_KEY;
    if (!key) return res.status(500).json({ error: 'API key missing' });

    // sample questions for demo
    const sample = [
        { id: 1, question: 'What is 2+2?', options: ['3', '4', '5', '6'], correct: 1 },
        { id: 2, question: 'Capital of India?', options: ['Delhi', 'Mumbai', 'Kolkata', 'Chennai'], correct: 0 }
    ];
    res.json({ success: true, questions: sample.slice(0, questionCount) });
});

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
});

// Start server
app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});
