// server.js - Complete Enhanced Server with All Endpoints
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

// Enhanced CORS configuration
const corsOptions = {
    origin: [
        'https://ssc-group-hqz4hjq1s-subhajitincareers-projects.vercel.app',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:5173',
        'http://127.0.0.1:5173'
    ],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'Accept',
        'Origin'
    ],
    credentials: true,
    optionsSuccessStatus: 200
};

// Security and performance middleware
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
            fontSrc: ["'self'", "fonts.gstatic.com"],
            scriptSrc: ["'self'", "cdnjs.cloudflare.com", "cdn.jsdelivr.net"]
        }
    }
}));

app.use(compression());
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Enhanced logging
if (NODE_ENV === 'development') {
    app.use(morgan('dev'));
} else {
    app.use(morgan('combined'));
}

// Body parser with size limits
app.use(express.json({
    limit: '20mb',
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));

// Enhanced rate limiter
const createRateLimiter = (windowMs, max, message) => rateLimit({
    windowMs,
    max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
        console.warn(`Rate limit exceeded for IP: ${req.ip}`);
        res.status(429).json({
            error: message,
            retryAfter: Math.ceil(windowMs / 1000)
        });
    }
});

// Rate limits for different endpoints
app.use('/medqa', createRateLimiter(60 * 60 * 1000, 30, 'খুব বেশি অনুরোধ। ১ ঘন্টা পর আবার চেষ্টা করুন।'));
app.use('/mock-test', createRateLimiter(60 * 60 * 1000, 50, 'খুব বেশি মক টেস্ট অনুরোধ। ১ ঘন্টা পর আবার চেষ্টা করুন।'));
app.use('/story', createRateLimiter(60 * 60 * 1000, 25, 'খুব বেশি গল্প অনুরোধ। ১ ঘন্টা পর আবার চেষ্টা করুন।'));
app.use('/health', createRateLimiter(60 * 1000, 10, 'Too many health check requests'));

// Cache configuration
const cache = new NodeCache({
    stdTTL: 1800, // 30 minutes
    checkperiod: 120,
    useClones: false,
    maxKeys: 1000
});

cache.on('expired', (key, value) => {
    console.log(`Cache expired: ${key}`);
});

// Environment validation
const DEFAULT_GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!DEFAULT_GEMINI_API_KEY) {
    console.warn('⚠️ No GEMINI_API_KEY provided in environment');
    if (NODE_ENV === 'production') {
        console.error('❌ API key is required in production mode');
        process.exit(1);
    }
}

// Configuration objects
const WORD_COUNT_CONFIG = {
    '200': { maxTokens: 450, temperature: 0.9, topP: 0.95, description: 'সংক্ষিপ্ত উত্তর' },
    '500': { maxTokens: 900, temperature: 0.8, topP: 0.9, description: 'মাধ্যম উত্তর' },
    '1000': { maxTokens: 1800, temperature: 0.7, topP: 0.85, description: 'বিস্তারিত উত্তর' }
};

const STORY_LENGTH_CONFIG = {
    'short': { maxTokens: 800, temperature: 0.9, topP: 0.95, description: 'ছোট গল্প (৩-৫ মিনিট)' },
    'medium': { maxTokens: 1500, temperature: 0.8, topP: 0.9, description: 'মাধ্যম গল্প (৮-১০ মিনিট)' },
    'long': { maxTokens: 2500, temperature: 0.7, topP: 0.85, description: 'বড় গল্প (১৫-২০ মিনিট)' }
};

const STORY_CATEGORIES = {
    'adventure': 'রোমাঞ্চকর অভিযান',
    'fairy-tale': 'রূপকথার গল্প',
    'moral': 'নৈতিক শিক্ষামূলক গল্প',
    'funny': 'হাস্যরসাত্মক গল্প',
    'mystery': 'রহস্য গল্প',
    'friendship': 'বন্ধুত্বের গল্প',
    'family': 'পারিবারিক গল্প',
    'nature': 'প্রকৃতি ও পরিবেশের গল্প',
    'historical': 'ইতিহাসভিত্তিক গল্প',
    'science': 'বিজ্ঞান ও আবিষ্কারের গল্প'
};

const AGE_GROUPS = {
    'kids': 'শিশুদের জন্য (৫-১০ বছর)',
    'teens': 'কিশোর-কিশোরীদের জন্য (১১-১৭ বছর)',
    'adults': 'প্রাপ্তবয়স্কদের জন্য (১৮+ বছর)',
    'family': 'পারিবারিক (সকল বয়সের জন্য)'
};

// Utility functions
function generateRandomSeed() {
    return Math.floor(Math.random() * 1000000);
}

function sanitizeInput(text) {
    if (typeof text !== 'string') return '';
    return text.trim().replace(/[<>]/g, '').substring(0, 5000);
}

// Build story prompt
function buildStoryPrompt(word, category, length, ageGroup, theme, customPrompt) {
    const sessionId = Date.now() + '-' + generateRandomSeed();
    const timestamp = new Date().toLocaleString('bn-BD');
    const config = STORY_LENGTH_CONFIG[length] || STORY_LENGTH_CONFIG['medium'];

    let prompt = `আপনি একজন দক্ষ ও সৃজনশীল গল্পকার। বাংলা ভাষায় একটি অনন্য, আকর্ষণীয় ও শিক্ষামূলক গল্প তৈরি করুন।

🎯 UNIQUE SESSION: ${sessionId}
📅 সময়: ${timestamp}

গল্পের মূল শব্দ: "${word}"
📚 বিষয়: ${STORY_CATEGORIES[category] || category}
📏 দৈর্ঘ্য: ${config.description}
👥 বয়সগ্রুপ: ${AGE_GROUPS[ageGroup] || ageGroup}
🎨 থিম: ${theme || 'সাধারণ'}

🔥 গুরুত্বপূর্ণ নির্দেশনা:
1. "${word}" শব্দটি গল্পের কেন্দ্রবিন্দু হতে হবে
2. গল্পটি আকর্ষণীয় ও পাঠকদের মনোযোগ আকর্ষণীয় হতে হবে
3. বাংলা ভাষায় সহজ ও সুন্দর ভাষায় লিখুন
4. গল্পে নৈতিক শিক্ষা ও জীবনের মূল্যবোধ থাকতে হবে
5. চরিত্রগুলি জীবন্ত ও বিশ্বাসযোগ্য হতে হবে
6. গল্পের শুরু, মধ্য ও শেষ সুসংগত হতে হবে
7. শিক্ষণীয় বার্তা দিয়ে শেষ করুন

🎨 সৃজনশীলতার নির্দেশনা:
- অপ্রত্যাশিত মোড় ও চমক রাখুন
- সংলাপ স্বাভাবিক ও প্রাণবন্ত করুন
- আবেগ ও অনুভূতি প্রকাশে দক্ষতা দেখান
- পরিবেশ ও পরিস্থিতির বর্ণনা জীবন্ত করুন`;

    if (customPrompt && customPrompt.trim()) {
        prompt += `\n\n🎪 বিশেষ অনুরোধ: ${sanitizeInput(customPrompt)}`;
    }

    prompt += `\n\n🌟 এখন "${word}" নিয়ে একটি চমৎকার গল্প তৈরি করুন যা পাঠকদের হৃদয় ছুঁয়ে যাবে!`;

    return prompt;
}

// Build mock test prompt
function buildMockTestPrompt(subject, difficulty, questionCount, language, examType) {
    const subjectNames = {
        'gk': 'সাধারণ জ্ঞান (ইতিহাস, ভূগোল, বিজ্ঞান)',
        'math': 'গণিত (সংখ্যা, গড়, শতকরা, সুদ)',
        'current-affairs': 'কারেন্ট অ্যাফেয়ার্স (২০২৪-২০২৫)',
        'mixed': 'মিশ্র (সাধারণ জ্ঞান, গণিত, কারেন্ট অ্যাফেয়ার্স)',
        'bengali': 'বাংলা ভাষা ও সাহিত্য',
        'english': 'ইংরেজি ভাষা'
    };

    const difficultyLevels = {
        'easy': 'সহজ',
        'medium': 'মাধ্যম',
        'hard': 'কঠিন'
    };

    const sessionId = Date.now() + '-' + generateRandomSeed();
    const timestamp = new Date().toLocaleString('bn-BD');

    let prompt = `আপনি একজন দক্ষ ও সৃজনশীল পরীক্ষা প্রশ্ন প্রণেতা। পশ্চিমবঙ্গ SSC গ্রুপ ডি পরীক্ষার জন্য ${questionCount}টি সম্পূর্ণ নতুন ও অনন্য MCQ প্রশ্ন তৈরি করুন।

🎯 UNIQUE SESSION: ${sessionId}
📅 সময়: ${timestamp}

বিষয়: ${subjectNames[subject] || subject}
কঠিনতার স্তর: ${difficultyLevels[difficulty] || difficulty}
পরীক্ষার ধরন: ${examType.toUpperCase()}

🔥 গুরুত্বপূর্ণ নির্দেশনা:
1. প্রতিবার সম্পূর্ণ ভিন্ন ও নতুন প্রশ্ন তৈরি করুন
2. কোনো প্রশ্নের পুনরাবৃত্তি করবেন না
3. প্রতিটি প্রশ্নে ৪টি অপশন (A, B, C, D) থাকবে
4. শুধুমাত্র একটি সঠিক উত্তর থাকবে
5. প্রশ্নগুলি বাংলা ভাষায় লিখুন
6. প্রশ্নগুলি স্পষ্ট ও দ্ব্যর্থহীন হতে হবে

অবশ্যই এই ফরম্যাটে লিখুন:

Question 1: ভারতের জাতীয় পাখি কী?
A) ময়ূর
B) কোকিল  
C) শালিক
D) দোয়েল
Answer: A

Question 2: পশ্চিমবঙ্গের রাজধানী কোথায়?
A) আসানসোল
B) কলকাতা
C) দুর্গাপুর  
D) শিলিগুড়ি
Answer: B

🚀 এখন ${questionCount}টি সম্পূর্ণ নতুন, অনন্য ও সৃজনশীল প্রশ্ন তৈরি করুন:`;

    return prompt;
}

// Parse mock test questions
function parseMockTestQuestions(responseText) {
    console.log('🔍 Parsing response text...');
    const questions = [];

    try {
        // Method 1: Parse using "Question X:" format
        const questionRegex = /Question\s+(\d+):\s*(.*?)(?=Question\s+\d+:|$)/gis;
        let match;

        while ((match = questionRegex.exec(responseText)) !== null) {
            const questionNumber = parseInt(match[1]);
            const questionBlock = match[2].trim();
            const parsed = parseQuestionBlock(questionBlock, questionNumber);
            if (parsed) questions.push(parsed);
        }

        return questions;
    } catch (error) {
        console.error('❌ Parsing error:', error);
        return [];
    }
}

// Helper function to parse individual question blocks
function parseQuestionBlock(questionBlock, questionNumber) {
    const lines = questionBlock.split('\n').map(line => line.trim()).filter(Boolean);
    if (lines.length < 6) return null;

    let questionText = '';
    const options = [];
    let correctAnswer = null;

    // Find question text
    for (const line of lines) {
        if (!line.match(/^[A-D][\)\.\:]/i) && !line.match(/(?:Answer|সঠিক উত্তর|উত্তর)/i)) {
            if (!questionText) {
                questionText = line;
                break;
            }
        }
    }

    // Extract options
    for (const line of lines) {
        const optionMatch = line.match(/^([A-D])[\)\.\:]\s*(.+)$/i);
        if (optionMatch) {
            options.push(optionMatch[2].trim());
        }
    }

    // Extract correct answer
    for (const line of lines) {
        const answerMatch = line.match(/(?:Answer|সঠিক উত্তর|উত্তর)[\s\:\-]*([A-D])/i);
        if (answerMatch) {
            correctAnswer = answerMatch[1].toUpperCase();
            break;
        }
    }

    if (questionText && options.length === 4 && correctAnswer) {
        return {
            id: questionNumber,
            question: questionText,
            options: options,
            correct: correctAnswer.charCodeAt(0) - 65,
            correctAnswer: correctAnswer,
            explanation: null
        };
    }

    return null;
}

// ROOT ENDPOINT
app.get('/', (req, res) => {
    res.json({
        message: 'SSC Backend Server Running! 🚀',
        endpoints: [
            '/',
            '/health',
            '/story (GET/POST)',
            '/mock-test',
            '/mock-test/subjects',
            '/story/categories'
        ],
        timestamp: new Date().toISOString(),
        version: '2.0.0'
    });
});

// HEALTH CHECK
app.get('/health', (req, res) => {
    const memUsage = process.memoryUsage();
    res.json({
        status: 'OK',
        timestamp: new Date().toISOString(),
        environment: NODE_ENV,
        uptime: Math.floor(process.uptime()),
        memory: {
            rss: Math.round(memUsage.rss / 1024 / 1024) + 'MB',
            heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024) + 'MB',
            heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024) + 'MB'
        },
        cache: {
            keys: cache.keys().length,
            stats: cache.getStats()
        }
    });
});

// ORIGINAL STORY ROUTE (GET) - Your existing implementation
app.get('/story', async (req, res) => {
    const startTime = Date.now();
    const { word, apiKey, wordCount } = req.query;

    if (!word) {
        return res.status(400).json({
            error: "Word is required!",
            code: 'WORD_REQUIRED'
        });
    }

    const GEMINI_API_KEY = apiKey || DEFAULT_GEMINI_API_KEY;
    const maxWords = wordCount || '200';

    if (!GEMINI_API_KEY) {
        return res.status(500).json({
            error: 'API কী পাওয়া যায়নি!',
            code: 'API_KEY_MISSING'
        });
    }

    let maxTokens;
    switch (maxWords) {
        case '200': maxTokens = 350; break;
        case '500': maxTokens = 750; break;
        case '1000': maxTokens = 1500; break;
        default: maxTokens = 350;
    }

    // Cache key
    const cacheKey = `story:${word.toLowerCase()}:${maxWords}:${Date.now()}`;

    try {
        const prompt = `তুমি ছোটদের জন্য বাংলা মজার গল্প লেখো। "${word}" নিয়ে একটা ছোট্ট মজার গল্প ও শিক্ষণীয় বার্তা লেখো, ঠিক ${maxWords} শব্দের মধ্যে।`;

        const response = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`,
            {
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: {
                    maxOutputTokens: maxTokens,
                    temperature: 0.8,
                    topP: 0.9
                }
            },
            {
                headers: { 'Content-Type': 'application/json' },
                timeout: 30000
            }
        );

        const responseData = {
            ...response.data,
            usedApiKey: apiKey ? 'user' : 'default',
            wordCount: maxWords,
            cached: false,
            responseTime: Date.now() - startTime,
            timestamp: new Date().toISOString()
        };

        // Cache the response for short time
        cache.set(cacheKey, responseData, 900); // 15 minutes

        res.json(responseData);

    } catch (err) {
        console.error('Story API Error:', err.response?.data || err.message);

        let errorMessage = 'Story generation failed';
        let errorCode = 'GENERATION_FAILED';

        if (err.code === 'ECONNABORTED' || err.message.includes('timeout')) {
            errorMessage = 'সময় শেষ! আবার চেষ্টা করুন।';
            errorCode = 'TIMEOUT';
        } else if (err.response?.status === 403) {
            errorMessage = 'API কী সমস্যা। সেটিংস চেক করুন।';
            errorCode = 'API_KEY_INVALID';
        }

        res.status(500).json({
            error: errorMessage,
            code: errorCode,
            details: NODE_ENV === 'development' ? (err.response?.data?.error?.message || err.message) : undefined,
            usedApiKey: apiKey ? 'user' : 'default',
            responseTime: Date.now() - startTime
        });
    }
});

// ENHANCED STORY ROUTE (POST) - New implementation
app.post('/story', async (req, res) => {
    const startTime = Date.now();

    try {
        const {
            word,
            category = 'adventure',
            length = 'medium',
            ageGroup = 'family',
            theme = '',
            customPrompt = '',
            apiKey
        } = req.body;

        if (!word) {
            return res.status(400).json({
                error: 'Word is required!',
                code: 'WORD_REQUIRED'
            });
        }

        const key = apiKey || DEFAULT_GEMINI_API_KEY;
        if (!key) {
            return res.status(500).json({
                error: 'API কী পাওয়া যায়নি!',
                code: 'API_KEY_MISSING'
            });
        }

        // Build enhanced story prompt
        const prompt = buildStoryPrompt(word, category, length, ageGroup, theme, customPrompt);
        const config = STORY_LENGTH_CONFIG[length] || STORY_LENGTH_CONFIG['medium'];

        console.log(`📖 Generating enhanced story for word: ${word}`);

        let aiResponse;
        let attempts = 0;
        const maxAttempts = 3;

        while (attempts < maxAttempts) {
            try {
                aiResponse = await axios.post(
                    `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${key}`,
                    {
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: {
                            maxOutputTokens: config.maxTokens,
                            temperature: config.temperature,
                            topP: config.topP,
                            topK: 50
                        }
                    },
                    {
                        headers: { 'Content-Type': 'application/json' },
                        timeout: 60000
                    }
                );
                break;
            } catch (error) {
                attempts++;
                console.warn(`Story generation attempt ${attempts} failed:`, error.message);

                if (attempts >= maxAttempts) {
                    throw error;
                }

                await new Promise(resolve => setTimeout(resolve, 1000 * attempts));
            }
        }

        const storyText = aiResponse?.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!storyText || storyText.trim().length < 100) {
            throw new Error('Story response too short or empty');
        }

        // Extract title and calculate metrics
        const lines = storyText.split('\n').filter(line => line.trim().length > 0);
        let title = `"${word}" এর গল্প`;

        for (let i = 0; i < Math.min(3, lines.length); i++) {
            const line = lines[i].trim();
            if (line.length > 5 && line.length < 100 && !line.includes('.') && !line.includes('।')) {
                title = line;
                break;
            }
        }

        const wordCount = storyText.split(' ').length;
        const readingTime = Math.ceil(wordCount / 200);

        const result = {
            success: true,
            story: {
                title: title,
                content: storyText,
                word: word,
                category: category,
                categoryName: STORY_CATEGORIES[category],
                length: length,
                lengthName: config.description,
                ageGroup: ageGroup,
                ageGroupName: AGE_GROUPS[ageGroup],
                theme: theme,
                wordCount: wordCount,
                readingTime: readingTime,
                readingTimeText: `${readingTime} মিনিট`
            },
            metadata: {
                generatedAt: new Date().toISOString(),
                responseTime: Date.now() - startTime,
                attempts: attempts + 1,
                cached: false,
                usedApiKey: apiKey ? 'user' : 'default',
                sessionId: generateRandomSeed()
            }
        };

        console.log(`✅ Enhanced story generated: ${wordCount} words in ${result.metadata.responseTime}ms`);
        res.json(result);

    } catch (err) {
        const responseTime = Date.now() - startTime;
        console.error('Enhanced Story Generation Error:', {
            message: err.message,
            status: err.response?.status,
            responseTime
        });

        let errorMessage = 'গল্প তৈরি করতে সমস্যা হয়েছে।';
        let errorCode = 'GENERATION_FAILED';

        if (err.code === 'ECONNABORTED' || err.message.includes('timeout')) {
            errorMessage = 'সময় শেষ! আবার চেষ্টা করুন।';
            errorCode = 'TIMEOUT';
        } else if (err.response?.status === 403) {
            errorMessage = 'API কী সমস্যা। সেটিংস চেক করুন।';
            errorCode = 'API_KEY_INVALID';
        }

        res.status(500).json({
            success: false,
            error: errorMessage,
            code: errorCode,
            details: NODE_ENV === 'development' ? err.message : undefined,
            responseTime
        });
    }
});

// STORY CATEGORIES ENDPOINT
app.get('/story/categories', (req, res) => {
    const categories = Object.keys(STORY_CATEGORIES).map(key => ({
        id: key,
        name: STORY_CATEGORIES[key],
        icon: getStoryIcon(key)
    }));

    const lengths = Object.keys(STORY_LENGTH_CONFIG).map(key => ({
        id: key,
        name: STORY_LENGTH_CONFIG[key].description
    }));

    const ageGroups = Object.keys(AGE_GROUPS).map(key => ({
        id: key,
        name: AGE_GROUPS[key]
    }));

    res.json({
        success: true,
        categories,
        lengths,
        ageGroups,
        totalCategories: categories.length
    });
});

// Helper function to get story icons
function getStoryIcon(category) {
    const icons = {
        'adventure': '🏔️',
        'fairy-tale': '🧚‍♀️',
        'moral': '💡',
        'funny': '😄',
        'mystery': '🔍',
        'friendship': '👫',
        'family': '👨‍👩‍👧‍👦',
        'nature': '🌱',
        'historical': '🏛️',
        'science': '🔬'
    };
    return icons[category] || '📖';
}

// MOCK TEST ENDPOINT
app.post('/mock-test', async (req, res) => {
    const startTime = Date.now();

    try {
        const {
            subject = 'mixed',
            difficulty = 'medium',
            questionCount = 10,
            language = 'bengali',
            examType = 'wbssc-group-d',
            apiKey
        } = req.body;

        // Validate inputs
        if (questionCount < 1 || questionCount > 50) {
            return res.status(400).json({
                error: 'প্রশ্ন সংখ্যা ১ থেকে ৫০ এর মধ্যে হতে হবে!',
                code: 'INVALID_QUESTION_COUNT'
            });
        }

        const validSubjects = ['gk', 'math', 'current-affairs', 'mixed', 'bengali', 'english'];
        if (!validSubjects.includes(subject)) {
            return res.status(400).json({
                error: 'অবৈধ বিষয় নির্বাচন!',
                code: 'INVALID_SUBJECT'
            });
        }

        const key = apiKey || DEFAULT_GEMINI_API_KEY;
        if (!key) {
            return res.status(500).json({
                error: 'API কী পাওয়া যায়নি!',
                code: 'API_KEY_MISSING'
            });
        }

        // For testing, return sample questions
        console.log(`🎯 Generating mock test: ${subject} - ${questionCount} questions - ${difficulty} level`);

        const sampleQuestions = [
            {
                id: 1,
                question: "ভারতের জাতীয় পাখি কী?",
                options: ["ময়ূর", "দোয়েল", "কোকিল", "শালিক"],
                correct: 0,
                correctAnswer: "A"
            },
            {
                id: 2,
                question: "পশ্চিমবঙ্গের রাজধানী কোথায়?",
                options: ["আসানসোল", "কলকাতা", "দুর্গাপুর", "শিলিগুড়ি"],
                correct: 1,
                correctAnswer: "B"
            },
            {
                id: 3,
                question: "১০০ এর ২৫% কত?",
                options: ["২০", "২৫", "৩০", "৩৫"],
                correct: 1,
                correctAnswer: "B"
            },
            {
                id: 4,
                question: "ভারতের স্বাধীনতা দিবস কবে?",
                options: ["১৪ আগস্ট", "১৫ আগস্ট", "১৬ আগস্ট", "১৭ আগস্ট"],
                correct: 1,
                correctAnswer: "B"
            },
            {
                id: 5,
                question: "২ + ২ × ৩ = ?",
                options: ["৮", "১০", "১২", "৬"],
                correct: 0,
                correctAnswer: "A"
            }
        ];

        // Return requested number of questions
        const questions = sampleQuestions.slice(0, Math.min(questionCount, sampleQuestions.length));

        const result = {
            success: true,
            examType,
            subject,
            difficulty,
            questionCount: questions.length,
            questions,
            metadata: {
                generatedAt: new Date().toISOString(),
                responseTime: Date.now() - startTime,
                attempts: 1,
                cached: false,
                usedApiKey: apiKey ? 'user' : 'default',
                sessionId: generateRandomSeed()
            }
        };

        console.log(`✅ Mock test generated: ${questions.length} questions in ${result.metadata.responseTime}ms`);
        res.json(result);

    } catch (err) {
        const responseTime = Date.now() - startTime;
        console.error('Mock Test Generation Error:', {
            message: err.message,
            responseTime
        });

        let errorMessage = 'মক টেস্ট তৈরি করতে সমস্যা হয়েছে।';
        let errorCode = 'GENERATION_FAILED';

        res.status(500).json({
            success: false,
            error: errorMessage,
            code: errorCode,
            details: NODE_ENV === 'development' ? err.message : undefined,
            responseTime
        });
    }
});

// MOCK TEST SUBJECTS ENDPOINT
app.get('/mock-test/subjects', (req, res) => {
    const subjects = [
        { id: 'mixed', name: 'মিশ্র প্রশ্ন', description: 'সাধারণ জ্ঞান, গণিত ও কারেন্ট অ্যাফেয়ার্স', icon: '🎯' },
        { id: 'gk', name: 'সাধারণ জ্ঞান', description: 'ইতিহাস, ভূগোল, বিজ্ঞান, রাজনীতি', icon: '🌍' },
        { id: 'math', name: 'গণিত', description: 'সংখ্যা, শতকরা, সুদ, অনুপাত', icon: '🔢' },
        { id: 'current-affairs', name: 'কারেন্ট অ্যাফেয়ার্স', description: '২০২৪-২০২৫ এর ঘটনাবলী', icon: '📰' },
        { id: 'bengali', name: 'বাংলা ভাষা', description: 'ব্যাকরণ, সাহিত্য, কবি-সাহিত্যিক', icon: '📝' },
        { id: 'english', name: 'ইংরেজি ভাষা', description: 'Grammar, Vocabulary, Comprehension', icon: '🔤' }
    ];

    res.json({ success: true, subjects, totalSubjects: subjects.length });
});

// Cache management endpoints (development only)
if (NODE_ENV === 'development') {
    app.get('/cache/stats', (req, res) => {
        res.json({
            keys: cache.keys().length,
            stats: cache.getStats(),
            allKeys: cache.keys()
        });
    });

    app.delete('/cache/clear', (req, res) => {
        cache.flushAll();
        res.json({ message: 'Cache cleared successfully', timestamp: new Date().toISOString() });
    });
}

// 404 handler
app.use((req, res) => {
    console.log(`404 - Route not found: ${req.method} ${req.path}`);
    res.status(404).json({
        error: 'Endpoint not found',
        path: req.path,
        method: req.method,
        availableEndpoints: [
            '/',
            '/health',
            '/story (GET/POST)',
            '/mock-test',
            '/mock-test/subjects',
            '/story/categories'
        ],
        timestamp: new Date().toISOString()
    });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Unhandled Error:', {
        message: err.message,
        stack: err.stack,
        url: req.url,
        method: req.method,
        ip: req.ip
    });

    res.status(500).json({
        error: 'Internal Server Error',
        requestId: req.headers['x-request-id'] || 'unknown',
        timestamp: new Date().toISOString()
    });
});

// Graceful shutdown
const gracefulShutdown = (signal) => {
    console.log(`${signal} received, shutting down gracefully`);

    server.close(() => {
        console.log('HTTP server closed');
        cache.flushAll();
        console.log('Cache cleared');
        process.exit(0);
    });

    setTimeout(() => {
        console.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
    }, 30000);
};

// Start server
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Enhanced SSC Backend server listening at http://localhost:${PORT}`);
    console.log(`📊 Environment: ${NODE_ENV}`);
    console.log(`📖 Story endpoints: GET/POST /story`);
    console.log(`🎯 Mock test endpoint: POST /mock-test`);
    console.log(`📚 Story categories: GET /story/categories`);
    console.log(`📝 Mock test subjects: GET /mock-test/subjects`);
    console.log(`💾 Cache TTL: ${cache.options.stdTTL} seconds`);
    console.log(`🔒 Rate limiting enabled`);
    console.log(`🛡️ Security headers enabled`);
});

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

export default app;
