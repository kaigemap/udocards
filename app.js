// 状態管理
const state = {
    frontImages: [],
    backImage: null,
    backImageUrl: null,
    deckName: '山札',
    cardSize: 2
};

// DOM要素参照
const elements = {
    uploadAreaFront: document.getElementById('uploadAreaFront'),
    inputFront: document.getElementById('inputFront'),
    previewGridFront: document.getElementById('previewGridFront'),

    uploadAreaBack: document.getElementById('uploadAreaBack'),
    inputBack: document.getElementById('inputBack'),
    backImagePreview: document.getElementById('backImagePreview'),

    backUploadContainer: document.getElementById('backUploadContainer'),
    backUrlContainer: document.getElementById('backUrlContainer'),
    backImageSource: document.getElementById('backImageSource'),
    backImageUrl: document.getElementById('backImageUrl'),
    backImagePreviewUrl: document.getElementById('backImagePreviewUrl'),

    loadZipBtn: document.getElementById('loadZipBtn'),
    inputZip: document.getElementById('inputZip'),

    deckName: document.getElementById('deckName'),
    cardSize: document.getElementById('cardSize'),
    deckList: document.getElementById('deckList'),
    frontCount: document.getElementById('frontCount'),
    cardCount: document.getElementById('cardCount'),
    backStatus: document.getElementById('backStatus'),

    downloadZipBtn: document.getElementById('downloadZipBtn'),
    resetBtn: document.getElementById('resetBtn'),

    successMessage: document.getElementById('successMessage'),
    errorMessage: document.getElementById('errorMessage')
};

// 共通ユーティリティ
function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
}

function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return Math.abs(hash).toString(16).padStart(32, '0');
}

async function sha256HexFromBuffer(buffer) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const bytes = new Uint8Array(hashBuffer);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function getImageExtension(mimeType) {
    const mimeMap = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/gif': 'gif',
        'image/webp': 'webp',
        'image/svg+xml': 'svg'
    };
    return mimeMap[mimeType] || 'jpg';
}

async function loadZipLibrary() {
    if (typeof JSZip !== 'undefined') return;
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

function findImageFileByHash(zipFiles, hash) {
    return Object.keys(zipFiles).find((path) => {
        const fileName = path.split('/').pop();
        return fileName && fileName.startsWith(hash + '.');
    });
}

// ZIP再読み込み
async function handleZipFile(file) {
    try {
        await loadZipLibrary();
        const zip = await JSZip.loadAsync(file);
        const xmlStr = await zip.file('data.xml').async('string');
        const parser = new DOMParser();
        const doc = parser.parseFromString(xmlStr, 'application/xml');

        state.frontImages = [];
        state.backImage = null;
        state.backImageUrl = null;

        const cards = doc.querySelectorAll('card');
        // read card size from first card if available
        const sizeNode = doc.querySelector('data[name="size"]');
        if (sizeNode) {
            const sizeVal = parseInt(sizeNode.textContent, 10);
            if (!isNaN(sizeVal)) {
                state.cardSize = sizeVal;
                if (elements.cardSize) elements.cardSize.value = sizeVal;
            }
        }
        for (let card of cards) {
            const frontHash = card.querySelector('data[name="front"]').textContent;
            const backVal = card.querySelector('data[name="back"]').textContent;

            const frontFilename = findImageFileByHash(zip.files, frontHash);
            if (frontFilename) {
                const blob = await zip.file(frontFilename).async('blob');
                state.frontImages.push({ name: frontFilename, data: URL.createObjectURL(blob), file: null, blob });
            }

            if (backVal) {
                if (/^https?:/.test(backVal)) {
                    state.backImageUrl = backVal;
                } else {
                    const backFilename = findImageFileByHash(zip.files, backVal);
                    if (backFilename) {
                        const blob = await zip.file(backFilename).async('blob');
                        state.backImage = { name: backFilename, data: URL.createObjectURL(blob), file: null, blob };
                    }
                }
            }
        }

        updateFrontPreview();
        updateBackImagePreview();
        updateStats();
        showMessage('ZIPから山札を読み込みました', 'success');
    } catch (err) {
        console.error(err);
        showMessage('ZIPの読み込みに失敗しました: ' + err.message, 'error');
    }
}

// 画像処理
function handleFrontImageFiles(files) {
    for (let file of files) {
        if (!file.type.startsWith('image/')) continue;
        const reader = new FileReader();
        reader.onload = (e) => {
            state.frontImages.push({ name: file.name, data: e.target.result, file, blob: null });
            updateFrontPreview();
            updateStats();
            showMessage(`「${file.name}」を追加しました`, 'success');
        };
        reader.readAsDataURL(file);
    }
}

function handleBackImageFile(file) {
    if (!file.type.startsWith('image/')) {
        showMessage('画像ファイルを選択してください', 'error');
        return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
        state.backImage = { name: file.name, data: e.target.result, file, blob: null };
        updateBackImagePreview();
        updateStats();
        showMessage('裏面画像が設定されました', 'success');
    };
    reader.readAsDataURL(file);
}

// プレビュー更新
function updateFrontPreview() {
    elements.previewGridFront.innerHTML = state.frontImages.map((img, idx) => `
        <div class="preview-item">
            <img src="${img.data}" alt="カード ${idx + 1}">
            <button class="remove-btn" onclick="removeFrontImage(${idx})" aria-label="画像 ${idx + 1} を削除">×</button>
        </div>
    `).join('');
    updateDeckList();
}

function updateBackImagePreview() {
    if (elements.backImageSource.value === 'upload') {
        if (state.backImage) {
            elements.backImagePreview.innerHTML = `<img src="${state.backImage.data}" alt="裏面">`;
            elements.backImagePreview.classList.remove('empty');
        } else {
            elements.backImagePreview.innerHTML = '画像なし';
            elements.backImagePreview.classList.add('empty');
        }
    }
}

function removeFrontImage(idx) {
    state.frontImages.splice(idx, 1);
    updateFrontPreview();
    updateStats();
}

// 統計更新
function updateStats() {
    elements.frontCount.textContent = state.frontImages.length;
    elements.cardCount.textContent = state.frontImages.length;

    const hasBack = state.backImage || state.backImageUrl;
    elements.backStatus.textContent = hasBack ? '✓' : '✕';
    elements.backStatus.style.color = hasBack ? '#51cf66' : '#d32f2f';

    const canGenerate = state.frontImages.length > 0 && hasBack;
    if (elements.downloadZipBtn) elements.downloadZipBtn.disabled = !canGenerate;
}


// 山札一覧更新
function updateDeckList() {
    const list = document.getElementById('deckList');
    if (!list) return;
    list.innerHTML = state.frontImages.map(img => `<li>${img.name}</li>`).join('');
}

// カードサイズ入力イベント
if (elements.cardSize) {
    elements.cardSize.addEventListener('change', e => {
        const val = parseInt(e.target.value, 10);
        if (!isNaN(val) && val > 0) {
            state.cardSize = val;
            showMessage(`カードサイズを${val}に設定しました`, 'success');
        }
        updateStats();
    });
}

// メッセージ
function showMessage(text, type) {
    const el = type === 'success' ? elements.successMessage : elements.errorMessage;
    el.innerHTML = text;
    el.style.display = 'block';
    setTimeout(() => { el.style.display = 'none'; }, 4000);
}

// XML生成
function generateXML() {
    let cardXML = '';
    state.frontImages.forEach((frontImg, idx) => {
        let backValue = '';
        if (elements.backImageSource.value === 'upload' && state.backImage) {
            backValue = hashString(state.backImage.name);
        } else if (elements.backImageSource.value === 'url') {
            backValue = state.backImageUrl;
        }
        const frontHash = hashString(frontImg.name + idx);
        // prefer value from input field if available
        let sizeVal = state.cardSize;
        if (elements.cardSize) {
            const parsed = parseInt(elements.cardSize.value, 10);
            if (!isNaN(parsed) && parsed > 0) sizeVal = parsed;
        }
        cardXML += `    <card location.name="table" location.x="0" location.y="0" posZ="0" state="0" rotate="0" owner="" zindex="0">
      <data name="card">
        <data name="image">
          <data type="image" name="imageIdentifier"></data>
          <data type="image" name="front">${frontHash}</data>
          <data type="image" name="back">${backValue}</data>
        </data>
        <data name="common">
          <data name="name">カード</data>
          <data name="size">${sizeVal}</data>
        </data>
        <data name="detail"></data>
      </data>
    </card>
`;
    });
    return `<?xml version="1.0" encoding="UTF-8"?>
<card-stack location.name="table" location.x="0" location.y="0" posZ="0" rotate="0" zindex="0" owner="" isShowTotal="true">
  <data name="card-stack">
    <data name="image">
      <data type="image" name="imageIdentifier"></data>
    </data>
    <data name="common">
      <data name="name">${state.deckName}</data>
    </data>
    <data name="detail"></data>
  </data>
  <node name="cardRoot">
${cardXML}  </node>
</card-stack>`;
}

// 画像データをArrayBufferとして取得するヘルパー
async function getImageArrayBuffer(img) {
    if (img.blob) {
        // ZIPから読み込んだ場合：Blobを直接ArrayBufferに変換
        return await img.blob.arrayBuffer();
    } else if (img.file) {
        // ファイルアップロードの場合：Fileオブジェクトから読み込む
        return await img.file.arrayBuffer();
    } else if (img.data && img.data.startsWith('data:')) {
        // Base64 data URLの場合
        const base64 = img.data.split(',')[1];
        const binary = atob(base64);
        const buffer = new ArrayBuffer(binary.length);
        const view = new Uint8Array(buffer);
        for (let i = 0; i < binary.length; i++) view[i] = binary.charCodeAt(i);
        return buffer;
    }
    throw new Error('画像データが取得できません: ' + img.name);
}

function getImageMimeType(img) {
    if (img.file) return img.file.type;
    if (img.blob) return img.blob.type;
    if (img.data && img.data.startsWith('data:')) return img.data.split(';')[0].split(':')[1];
    return 'image/png';
}

// ZIP出力
elements.downloadZipBtn.addEventListener('click', async () => {
    if (state.frontImages.length === 0) {
        showMessage('表面画像を追加してください', 'error');
        return;
    }
    await loadZipLibrary();
    try {
        const zip = new JSZip();
        const sizeVal = (elements.cardSize && !isNaN(parseInt(elements.cardSize.value, 10)))
            ? parseInt(elements.cardSize.value, 10) : state.cardSize;

        // 裏面画像の処理
        let backHash = null;
        if (state.backImage) {
            const backBuffer = await getImageArrayBuffer(state.backImage);
            backHash = await sha256HexFromBuffer(backBuffer);
            const backMime = getImageMimeType(state.backImage);
            const backExt = getImageExtension(backMime);
            zip.file(`${backHash}.${backExt}`, backBuffer);
        }

        // 表面画像の処理
        const frontHashes = [];
        for (let idx = 0; idx < state.frontImages.length; idx++) {
            const img = state.frontImages[idx];
            const buffer = await getImageArrayBuffer(img);
            const hash = await sha256HexFromBuffer(buffer);
            const mime = getImageMimeType(img);
            const ext = getImageExtension(mime);
            zip.file(`${hash}.${ext}`, buffer);
            frontHashes.push(hash);
        }

        let cardXML = '';
        frontHashes.forEach((hash) => {
            const backValue = state.backImage ? backHash : (state.backImageUrl || '');
            cardXML += `    <card location.name="table" location.x="0" location.y="0" posZ="0" state="0" rotate="0" owner="" zindex="0">
      <data name="card">
        <data name="image">
          <data type="image" name="imageIdentifier"></data>
          <data type="image" name="front">${hash}</data>
          <data type="image" name="back">${backValue}</data>
        </data>
        <data name="common">
          <data name="name">カード</data>
          <data name="size">${sizeVal}</data>
        </data>
        <data name="detail"></data>
      </data>
    </card>
`;
        });
        const updateXml = `<?xml version="1.0" encoding="UTF-8"?>
<card-stack location.name="table" location.x="0" location.y="0" posZ="0" rotate="0" zindex="0" owner="" isShowTotal="true">
  <data name="card-stack">
    <data name="image">
      <data type="image" name="imageIdentifier"></data>
    </data>
    <data name="common">
      <data name="name">${state.deckName}</data>
    </data>
    <data name="detail"></data>
  </data>
  <node name="cardRoot">
${cardXML}  </node>
</card-stack>`;
        zip.file('data.xml', updateXml);
        const readme = `# ${state.deckName} - Udonarium山札

このZipファイルは[Udonarium](https://udonarium.app/)で使用するための山札データです。

## 使用方法

1. Udonarium をブラウザで開きます
2. メニューから「ファイルを開く」を選択します
3. このZipファイルを選択します
4. 山札がテーブルに追加されます

## ファイル構成

- \`data.xml\`: 山札データ本体
- 画像ファイルはルート直下に配置され、XML内では拡張子なしのハッシュ値で参照されます。
  - 例：\`abcd1234.png\` → \`<data type=\"image\" name=\"front\">abcd1234</data>\`

## 注意

- 画像ファイルは自動的に生成されます。
- 裏面画像をアップロードした場合も同様にハッシュ名になります。
- XMLを手動でエディタで編集することも可能です
`;
        zip.file('README.md', readme);
        const outputBlob = await zip.generateAsync({ type: 'blob' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(outputBlob);
        link.download = `${state.deckName || 'deck'}_${new Date().toISOString().split('T')[0]}.zip`;
        link.click();
        showMessage('ZIPをダウンロードしました', 'success');
    } catch (err) {
        console.error(err);
        showMessage('ZIP出力に失敗しました: ' + err.message, 'error');
    }
});

// イベント登録
['dragenter','dragover','dragleave','drop'].forEach(evt=>{
    elements.uploadAreaFront.addEventListener(evt, preventDefaults);
    elements.uploadAreaBack.addEventListener(evt, preventDefaults);
});
['dragenter','dragover'].forEach(evt=>{
    elements.uploadAreaFront.addEventListener(evt, ()=>elements.uploadAreaFront.classList.add('dragover'));
    elements.uploadAreaBack.addEventListener(evt, ()=>elements.uploadAreaBack.classList.add('dragover'));
});
['dragleave','drop'].forEach(evt=>{
    elements.uploadAreaFront.addEventListener(evt, ()=>elements.uploadAreaFront.classList.remove('dragover'));
    elements.uploadAreaBack.addEventListener(evt, ()=>elements.uploadAreaBack.classList.remove('dragover'));
});
elements.uploadAreaFront.addEventListener('drop', e=>{
    handleFrontImageFiles(e.dataTransfer.files);
});
elements.uploadAreaBack.addEventListener('drop', e=>{
    if(e.dataTransfer.files.length) handleBackImageFile(e.dataTransfer.files[0]);
});
elements.uploadAreaFront.addEventListener('click', ()=>elements.inputFront.click());
elements.uploadAreaBack.addEventListener('click', ()=>elements.inputBack.click());
elements.inputFront.addEventListener('click', e=>e.stopPropagation());
elements.inputBack.addEventListener('click', e=>e.stopPropagation());
elements.inputFront.addEventListener('change', e=>handleFrontImageFiles(e.target.files));
elements.inputBack.addEventListener('change', e=>{ if(e.target.files.length) handleBackImageFile(e.target.files[0]);});
elements.backImageSource.addEventListener('change', e=>{
    if(e.target.value==='upload'){
        elements.backUploadContainer.style.display='block';
        elements.backUrlContainer.style.display='none';
        state.backImageUrl=null;
    } else {
        elements.backUploadContainer.style.display='none';
        elements.backUrlContainer.style.display='block';
        state.backImage=null;
    }
    updateBackImagePreview();
    updateStats();
});
elements.backImageUrl.addEventListener('change', ()=>{
    const url=elements.backImageUrl.value.trim();
    if(url){
        const img=new Image();
        img.crossOrigin='anonymous';
        img.onload=()=>{
            state.backImageUrl=url;
            elements.backImagePreviewUrl.innerHTML=`<img src="${url}" alt="裏面画像">`;
            elements.backImagePreviewUrl.classList.remove('empty');
            updateStats();
            showMessage('裏面画像が設定されました','success');
        };
        img.onerror=()=>showMessage('画像を読み込めませんでした。URLが正しいか確認してください。','error');
        img.src=url;
    }
});
elements.loadZipBtn.addEventListener('click', ()=>elements.inputZip.click());
elements.inputZip.addEventListener('change', e=>{
    if(e.target.files.length){ handleZipFile(e.target.files[0]); e.target.value=''; }
});
elements.deckName.addEventListener('change', e=>{ state.deckName=e.target.value||'山札'; });
elements.resetBtn.addEventListener('click', ()=>{
    if(confirm('すべての入力をリセットしますか？')){
        state.frontImages=[];
        state.backImage=null;
        state.backImageUrl=null;
        state.deckName='山札';
        state.cardSize=2;
        elements.inputFront.value='';
        elements.inputBack.value='';
        elements.backImageUrl.value='';
        elements.deckName.value='';
        if(elements.cardSize) elements.cardSize.value = 2;
        updateFrontPreview();
        updateBackImagePreview();
        elements.backImagePreviewUrl.innerHTML='URLなし';
        elements.backImagePreviewUrl.classList.add('empty');
        updateStats();
        updateDeckList();
        showMessage('リセットしました','success');
    }
});

// 初期化
updateStats();
