// ========== 1. 配置 & 本地存储 API Key ==========
const API_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
let API_KEY = localStorage.getItem("LINGXI_API_KEY") || "";

// 首次使用引导用户输入API Key
if (!API_KEY) {
    const inputKey = prompt("请输入阿里云百炼API Key（将存储在本地）：");
    if (inputKey) {
        localStorage.setItem("LINGXI_API_KEY", inputKey);
        API_KEY = inputKey;
    } else {
        alert("未配置API Key，无法使用AI功能！");
    }
}

// ========== 2. DOM 元素 ==========
const welcomeSection = document.getElementById("welcome-section");
const chatContainer = document.getElementById("chat-container");
const userInput = document.getElementById("user-input");
const sendBtn = document.getElementById("send-btn");
const themeToggle = document.getElementById("theme-toggle");
const clearBtn = document.getElementById("clear-btn");
const uploadBtn = document.getElementById("upload-btn");
const imageUpload = document.getElementById("image-upload");
const imagePreview = document.getElementById("image-preview");
const quickCards = document.querySelectorAll(".card");

// ========== 3. 全局状态 ==========
let isGenerating = false;       // 是否正在生成
let isPaused = false;           // 是否被暂停
let abortController = null;     // 中断控制器
let currentImages = [];         // 当前上传的图片
let currentQuestion = "";       // 当前的问题
let currentAiMessageDiv = null; // 当前AI消息DOM
let currentReply = "";          // 当前AI回复内容
let typewriterInterval = null;  // 打字机定时器

// ========== 4. 主题切换（本地存储） ==========
function initTheme() {
    const savedTheme = localStorage.getItem("lingxi-theme") || "dark";
    document.body.className = savedTheme;
    themeToggle.textContent = savedTheme === "dark" ? "☀️" : "🌙";
}

function toggleTheme() {
    const currentTheme = document.body.className;
    const newTheme = currentTheme === "dark" ? "light" : "dark";
    document.body.className = newTheme;
    localStorage.setItem("lingxi-theme", newTheme);
    themeToggle.textContent = newTheme === "dark" ? "☀️" : "🌙";
}

// ========== 5. 图片上传 & 预览 ==========
function handleImageUpload(e) {
    const files = e.target.files;
    if (!files.length) return;
    
    currentImages = [];
    for (const file of files) {
        if (!file.type.startsWith("image/")) continue;
        if (file.size > 5 * 1024 * 1024) {
            alert("图片大小不能超过5MB");
            continue;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            currentImages.push(e.target.result);
            renderImagePreview();
            sendBtn.disabled = false;
        };
        reader.readAsDataURL(file);
    }
    imageUpload.value = "";
}

function renderImagePreview() {
    imagePreview.innerHTML = "";
    if (currentImages.length === 0) {
        imagePreview.classList.add("hidden");
        return;
    }
    imagePreview.classList.remove("hidden");
    currentImages.forEach((imgData, index) => {
        const item = document.createElement("div");
        item.className = "preview-item";
        item.innerHTML = `
            <img src="${imgData}" alt="预览图" />
            <button class="remove-btn" data-index="${index}">×</button>
        `;
        imagePreview.appendChild(item);
    });
    imagePreview.querySelectorAll(".remove-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const idx = parseInt(e.target.dataset.index);
            currentImages.splice(idx, 1);
            renderImagePreview();
            if (!isGenerating && !isPaused) {
                sendBtn.disabled = !userInput.value.trim() && currentImages.length === 0;
            }
        });
    });
}

// ========== 6. 消息渲染 ==========
function addUserMessage(text, images = []) {
    const messageDiv = document.createElement("div");
    messageDiv.className = "message user";
    // 替换换行符为<br>，保证用户输入的换行正确显示
    let contentHTML = `<div class="message-content">${text.replace(/\n/g, "<br>")}`;
    if (images.length > 0) {
        contentHTML += `<div class="user-images" style="margin-top:8px;display:flex;gap:8px;">`;
        images.forEach(img => {
            contentHTML += `<img src="${img}" style="max-width:100px;max-height:100px;border-radius:8px;" />`;
        });
        contentHTML += `</div>`;
    }
    contentHTML += `</div>`;
    messageDiv.innerHTML = contentHTML;
    chatContainer.appendChild(messageDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
}

function addAIThinkingMessage() {
    const messageDiv = document.createElement("div");
    messageDiv.className = "message ai";
    messageDiv.innerHTML = `
        <div class="message-avatar">
            <img src="./assets/灵犀ai.png" alt="灵犀AI" />
        </div>
        <div class="message-content thinking">思考中...</div>
    `;
    chatContainer.appendChild(messageDiv);
    chatContainer.scrollTop = chatContainer.scrollHeight;
    return messageDiv;
}

// ========== 7. 给代码块添加复制按钮（和图2完全一致） ==========
function addCopyButtonsToCodeBlocks(container) {
    container.querySelectorAll("pre").forEach(preBlock => {
        // 避免重复添加
        if (preBlock.querySelector(".copy-btn")) return;

        const copyBtn = document.createElement("button");
        copyBtn.className = "copy-btn";
        copyBtn.innerHTML = "📋"; // 和图2一样的图标
        copyBtn.title = "复制代码";
        copyBtn.style.cssText = `
            position: absolute;
            top: 8px;
            right: 8px;
            background: rgba(255,255,255,0.1);
            border: none;
            border-radius: 4px;
            width: 24px;
            height: 24px;
            cursor: pointer;
            color: #fff;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 12px;
        `;

        copyBtn.onclick = async (e) => {
            e.stopPropagation();
            const codeBlock = preBlock.querySelector("code");
            try {
                await navigator.clipboard.writeText(codeBlock.textContent);
                copyBtn.innerHTML = "✅";
                setTimeout(() => copyBtn.innerHTML = "📋", 1500);
            } catch (err) {
                console.error("复制失败：", err);
                copyBtn.innerHTML = "❌";
                setTimeout(() => copyBtn.innerHTML = "📋", 1500);
            }
        };

        preBlock.style.position = "relative";
        preBlock.appendChild(copyBtn);
    });
}

// ========== 8. 打字机 & 流式响应（完美修复：代码块+复制+打字机） ==========
function startTypewriter() {
    if (typewriterInterval) clearInterval(typewriterInterval);
    const contentDiv = currentAiMessageDiv.querySelector(".message-content");
    contentDiv.classList.remove("thinking");

    let index = 0;
    const fullText = currentReply;

    typewriterInterval = setInterval(() => {
        if (isPaused) {
            clearInterval(typewriterInterval);
            return;
        }
        if (index >= fullText.length) {
            clearInterval(typewriterInterval);
            typewriterInterval = null;
            // 渲染完成后给所有代码块加复制按钮
            addCopyButtonsToCodeBlocks(contentDiv);
            isGenerating = false;
            isPaused = false;
            sendBtn.textContent = "↑";
            sendBtn.disabled = false;
            return;
        }

        // ✅ 核心：逐字解析 Markdown，保证代码块结构完整
        const newText = fullText.slice(0, index + 1);
        contentDiv.innerHTML = marked.parse(newText);
        // 每次渲染都给新出现的代码块加复制按钮
        addCopyButtonsToCodeBlocks(contentDiv);
        index++;
        chatContainer.scrollTop = chatContainer.scrollHeight;
    }, 30);
}

// ========== 9. 阿里云百炼API调用 ==========
async function callAliyunAI(question, images = []) {
    if (!API_KEY) throw new Error("请先配置API Key！");
    abortController = new AbortController();
    try {
        const content = [{ type: "text", text: question || "请分析这张图片的内容" }];
        for (const imgBase64 of images) {
            content.push({ type: "image_url", image_url: { url: imgBase64 } });
        }
        const messages = [{ role: "user", content: content }];
        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${API_KEY}`
            },
            body: JSON.stringify({
                model: "qwen-vl-plus",
                messages: messages,
                temperature: 0.7,
                top_p: 0.8
            }),
            signal: abortController.signal
        });
        if (abortController.signal.aborted) throw new Error("生成已暂停");
        if (!response.ok) {
            const err = await response.json().catch(() => ({ error: { message: "请求失败" } }));
            throw new Error(`[${response.status}] ${err.error?.message || "API请求失败"}`);
        }
        const data = await response.json();
        return data.choices[0].message.content;
    } catch (e) {
        if (e.name === "AbortError" || e.message === "生成已暂停") return "";
        throw e;
    }
}

// ========== 10. 清空对话 & 恢复首页 ==========
function clearChat() {
    chatContainer.innerHTML = "";
    currentImages = [];
    renderImagePreview();
    welcomeSection.classList.remove("hidden");
    isGenerating = false;
    isPaused = false;
    abortController = null;
    currentQuestion = "";
    currentAiMessageDiv = null;
    currentReply = "";
    if (typewriterInterval) clearInterval(typewriterInterval);
    typewriterInterval = null;
    sendBtn.textContent = "↑";
    sendBtn.disabled = true;
    // 清空输入框并重置高度
    userInput.value = "";
    userInput.style.height = "auto";
    userInput.style.height = "44px";
}

// ========== 11. 暂停/继续生成 ==========
function resumeGeneration() {
    if (!isPaused || !currentAiMessageDiv) return;
    isPaused = false;
    sendBtn.textContent = "■";
    const contentDiv = currentAiMessageDiv.querySelector(".message-content");
    contentDiv.textContent = contentDiv.textContent.replace("（已暂停，点击继续）", "");
    startTypewriter();
}

function pauseGeneration() {
    if (!isGenerating || isPaused) return;
    isPaused = true;
    sendBtn.textContent = "▶";
    if (abortController && !abortController.signal.aborted) abortController.abort();
    const contentDiv = currentAiMessageDiv.querySelector(".message-content");
    if (!contentDiv.textContent.includes("（已暂停，点击继续）")) {
        contentDiv.textContent += "（已暂停，点击继续）";
    }
}

// ========== 12. 核心：发送消息逻辑 ==========
async function sendMessage() {
    const text = userInput.value.trim();
    if (isPaused) {
        resumeGeneration();
        return;
    }
    if (isGenerating && !isPaused) {
        pauseGeneration();
        return;
    }
    if (!text && currentImages.length === 0) {
        alert("请输入问题或上传图片！");
        return;
    }
    welcomeSection.classList.add("hidden");
    currentQuestion = text;
    isGenerating = true;
    isPaused = false;
    sendBtn.textContent = "■";
    sendBtn.disabled = false;
    addUserMessage(text, currentImages);
    // 清空输入框并重置高度
    userInput.value = "";
    userInput.style.height = "auto";
    userInput.style.height = "44px";
    const images = [...currentImages];
    currentImages = [];
    renderImagePreview();
    currentAiMessageDiv = addAIThinkingMessage();
    try {
        currentReply = await callAliyunAI(currentQuestion, images);
        if (isPaused) return;
        if (currentReply && typeof marked !== "undefined") {
            startTypewriter();
        } else {
            const contentDiv = currentAiMessageDiv.querySelector(".message-content");
            contentDiv.textContent = currentReply || "生成已完成";
        }
    } catch (e) {
        const contentDiv = currentAiMessageDiv.querySelector(".message-content");
        contentDiv.classList.remove("thinking");
        contentDiv.textContent = `❌ ${e.message}`;
        isGenerating = false;
        isPaused = false;
        sendBtn.textContent = "↑";
        sendBtn.disabled = false;
        console.error("AI生成错误：", e);
    }
}

// ========== 13. 事件绑定 ==========
function bindEvents() {
    // 输入内容变化时，更新发送按钮状态 + 自动调整textarea高度
    userInput.addEventListener("input", () => {
        // 自动调整高度：先重置为auto，再设置为scrollHeight（内容高度）
        userInput.style.height = "auto";
        userInput.style.height = Math.min(userInput.scrollHeight, 120) + "px";
        
        if (!isGenerating && !isPaused) {
            sendBtn.disabled = !userInput.value.trim() && currentImages.length === 0;
        }
    });

    // 键盘事件：处理 Shift+Enter 换行，Enter 发送
    userInput.addEventListener("keydown", e => {
        if (e.key === "Enter") {
            if (e.shiftKey) {
                // Shift+Enter：插入换行（不发送）
                e.preventDefault();
                const start = userInput.selectionStart;
                const end = userInput.selectionEnd;
                const text = userInput.value;
                // 在光标位置插入换行符
                userInput.value = text.substring(0, start) + "\n" + text.substring(end);
                // 移动光标到换行后
                userInput.selectionStart = userInput.selectionEnd = start + 1;
                // 触发input事件，更新高度
                userInput.dispatchEvent(new Event("input"));
            } else {
                // 普通Enter：发送消息
                e.preventDefault();
                sendMessage();
            }
        }
    });

    sendBtn.addEventListener("click", sendMessage);
    uploadBtn.addEventListener("click", () => imageUpload.click());
    imageUpload.addEventListener("change", handleImageUpload);
    themeToggle.addEventListener("click", toggleTheme);
    clearBtn.addEventListener("click", clearChat);
    quickCards.forEach(card => {
        card.addEventListener("click", () => {
            if (isGenerating && !isPaused) return;
            userInput.value = card.dataset.question;
            // 触发input事件，更新高度和按钮状态
            userInput.dispatchEvent(new Event("input"));
            sendMessage();
        });
    });
    window.addEventListener("load", () => {
        userInput.focus();
        sendBtn.disabled = true;
    });
}

// ========== 14. 初始化（修复 hljs 未定义） ==========
window.addEventListener("DOMContentLoaded", () => {
    initTheme();
    bindEvents();
    window.addEventListener("load", () => {
        if (typeof marked !== "undefined") {
            marked.setOptions({
                highlight: (code, lang) => {
                    if (typeof hljs !== "undefined") {
                        return hljs.highlightAuto(code, [lang]).value;
                    }
                    return code;
                },
                breaks: true,
                gfm: true,
                mangle: false,
                headerIds: false
            });
        }
        console.log("灵犀AI助手初始化完成！");
    });
});