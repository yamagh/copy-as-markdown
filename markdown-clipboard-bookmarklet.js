/**
 * Markdown クリップブックマークレット
 * Web ページのメインコンテンツを抽出し、Markdown 形式でクリップボードにコピーする
 */

(function() {
  'use strict';

  // ==================== 設定 ====================

  // 設定キー（localStorage）
  const CONFIG_KEY = 'markdownClipboardConfig';

  // デフォルト設定
  const DEFAULT_CONFIG = {
    includeImages: true,
    excludeSelectors: [
      '.ads', '.advertisement', '.ad-container', '.ad-',
      '.sns-share', '.social-share', '.share-buttons', '.share-',
      '.comment', '.comments',
      '.breadcrumb', '.breadcrumbs',
      '.cookie', '.privacy',
      '.sticky', '.overlay', '.modal', '.popup'
    ]
  };

  // 除外するタグ
  const EXCLUDED_TAGS = ['script', 'style', 'noscript', 'iframe', 'svg', 'canvas', 'nav', 'footer', 'aside', 'header'];

  // 本文要素を特定するための ID パターン
  const CONTENT_ID_PATTERNS = ['content', 'main', 'article', 'post', 'body', 'entry', 'container'];

  // 本文要素を特定するためのクラスパターン
  const CONTENT_CLASS_PATTERNS = [
    'post-body', 'entry-content', 'article-content', 'content',
    'post-content', 'article-body', 'post-body', 'entry-body',
    'markdown', 'article', 'post'
  ];

  // ==================== 設定管理 ====================

  /**
   * 設定を読み込む
   */
  function loadConfig() {
    try {
      const stored = localStorage.getItem(CONFIG_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return { ...DEFAULT_CONFIG, ...parsed };
      }
    } catch (e) {
      console.error('設定の読み込みに失敗しました:', e);
    }
    return { ...DEFAULT_CONFIG };
  }

  /**
   * 設定を保存する
   */
  function saveConfig(config) {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
      return true;
    } catch (e) {
      console.error('設定の保存に失敗しました:', e);
      return false;
    }
  }

  /**
   * 除外セレクタのリストを取得（ベース + カスタム）
   */
  function getExcludedSelectors() {
    const config = loadConfig();
    const customSelectors = config.excludeSelectors || [];
    // CSS セレクタとして使用できる形式に変換
    return customSelectors.map(sel => sel.trim()).filter(sel => sel);
  }

  /**
   * 画像リンクを含めるか判定
   */
  function shouldIncludeImage() {
    const config = loadConfig();
    return config.includeImages !== false;
  }

  // ==================== ヘルパー関数 ====================

  /**
   * 要素が画面に表示されているか判定
   */
  function isElementVisible(element) {
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  /**
   * 要素が除外されるべきか判定
   */
  function shouldExcludeElement(element) {
    // タグ名で除外
    if (EXCLUDED_TAGS.includes(element.tagName.toLowerCase())) {
      return true;
    }

    // クラス名で除外（ベースパターン）
    const className = element.className.toLowerCase();
    const basePatterns = [
      'ads', 'advertisement', 'ad-container', 'ad-',
      'sns-share', 'social-share', 'share-buttons', 'share-',
      'comment', 'comments',
      'breadcrumb', 'breadcrumbs',
      'cookie', 'privacy',
      'sticky', 'overlay', 'modal', 'popup'
    ];
    for (const pattern of basePatterns) {
      if (className.includes(pattern)) {
        return true;
      }
    }

    // カスタム除外セレクタで除外
    const customSelectors = getExcludedSelectors();
    for (const selector of customSelectors) {
      try {
        if (element.matches(selector)) {
          return true;
        }
      } catch (e) {
        // 無効なセレクタは無視
      }
    }

    // 表示状態で除外
    if (!isElementVisible(element)) {
      return true;
    }

    return false;
  }

  /**
   * URL を絶対パスに変換
   */
  function toAbsoluteUrl(url) {
    if (!url) return '';
    try {
      return new URL(url, window.location.href).href;
    } catch (e) {
      return url;
    }
  }

  // ==================== コンテンツ特定 ====================

  /**
   * 本文コンテンツ要素を特定
   */
  function findMainContent() {
    // 1. セマンティック要素を優先
    let content = document.querySelector('article, main');
    if (content && isElementVisible(content) && !shouldExcludeElement(content)) {
      return content;
    }

    // 2. ID パターンで検索
    for (const pattern of CONTENT_ID_PATTERNS) {
      const element = document.getElementById(pattern);
      if (element && isElementVisible(element) && !shouldExcludeElement(element)) {
        return element;
      }
    }

    // 3. クラス名パターンで検索
    const allElements = document.querySelectorAll('*');
    for (const element of allElements) {
      const className = element.className.toLowerCase();
      for (const pattern of CONTENT_CLASS_PATTERNS) {
        if (className.includes(pattern)) {
          if (isElementVisible(element) && !shouldExcludeElement(element)) {
            return element;
          }
        }
      }
    }

    // 4. スコアリングによる推測
    content = findContentByScoring(allElements);
    if (content) {
      return content;
    }

    // 5. fallback: body
    return document.body;
  }

  /**
   * スコアリングによるコンテンツ推測
   * 句読点密度、ブロック要素密度、リンク密度などを考慮
   */
  function findContentByScoring(allElements) {
    let bestElement = null;
    let bestScore = 0;

    for (const element of allElements) {
      // 除外要素はスキップ
      if (shouldExcludeElement(element)) {
        continue;
      }

      // 大きすぎる/小さすぎる要素は除外
      const rect = element.getBoundingClientRect();
      if (rect.width < 300 || rect.height < 100) {
        continue;
      }

      let score = 0;
      const text = element.textContent || '';

      // 句読点の密度（日本語コンテンツ）
      const jaPunctuationCount = (text.match(/[、。]/g) || []).length;
      const wordCount = text.replace(/\s/g, '').length;
      if (wordCount > 50) {
        score += jaPunctuationCount / Math.max(1, wordCount) * 1000;
      }

      // ブロック要素の密度
      const blockElements = element.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, div');
      score += blockElements.length * 10;

      // リンク密度（低すぎるのも高すぎるのも NG）
      const links = element.querySelectorAll('a');
      const linkDensity = links.length / Math.max(1, wordCount);
      if (linkDensity < 0.3) {
        score += 20; // リンクが少ないのは良い指標
      }

      // 画像密度
      const images = element.querySelectorAll('img');
      if (images.length <= 5) {
        score += 10; // 画像が多すぎない
      }

      if (score > bestScore) {
        bestScore = score;
        bestElement = element;
      }
    }

    return bestElement;
  }

  // ==================== HTML → Markdown 変換 ====================

  /**
   * 再帰的にノードを変換
   */
  function transformNode(node, context = {}) {
    // テキストノード
    if (node.nodeType === Node.TEXT_NODE) {
      let text = node.textContent;
      // 連続するスペースを 1 つに
      text = text.replace(/\s+/g, ' ');
      return text;
    }

    // コメントノード
    if (node.nodeType === Node.COMMENT_NODE) {
      return '';
    }

    // 要素ノード
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tagName = node.tagName.toLowerCase();

      // 除外要素はスキップ（子要素も変換しない）
      if (shouldExcludeElement(node)) {
        return '';
      }

      // 変換ルール
      switch (tagName) {
        case 'h1':
          return `\n# ${transformChildren(node)}\n\n`;
        case 'h2':
          return `\n## ${transformChildren(node)}\n\n`;
        case 'h3':
          return `\n### ${transformChildren(node)}\n\n`;
        case 'h4':
          return `\n#### ${transformChildren(node)}\n\n`;
        case 'h5':
          return `\n##### ${transformChildren(node)}\n\n`;
        case 'h6':
          return `\n###### ${transformChildren(node)}\n\n`;

        case 'p':
          const pText = transformChildren(node).trim();
          return pText ? `\n${pText}\n\n` : '';

        case 'br':
          return '  \n';

        case 'hr':
          return '\n---\n\n';

        case 'strong':
        case 'b':
          const strongText = transformChildren(node);
          return `**${strongText}**`;

        case 'em':
        case 'i':
          const emText = transformChildren(node);
          return `*${emText}*`;

        case 'u':
          const uText = transformChildren(node);
          return `<u>${uText}</u>`;

        case 's':
        case 'strike':
        case 'del':
          const sText = transformChildren(node);
          return `~~${sText}~~`;

        case 'a':
          const href = toAbsoluteUrl(node.getAttribute('href') || '');
          const linkText = transformChildren(node).trim();
          if (!href) return linkText;
          return `[${linkText}](${href})`;

        case 'img':
          // 画像を含めない設定の場合、空文字を返す
          if (!shouldIncludeImage()) {
            return '';
          }
          const src = toAbsoluteUrl(node.getAttribute('src') || '');
          const alt = node.getAttribute('alt') || '';
          return `![${alt}](${src})`;

        case 'blockquote':
          const blockquoteText = transformChildren(node).trim();
          const lines = blockquoteText.split('\n').filter(line => line.trim());
          const quotedLines = lines.map(line => {
            const trimmed = line.trim();
            return trimmed.startsWith('>') ? trimmed : `> ${trimmed}`;
          });
          return `\n${quotedLines.join('\n')}\n\n`;

        case 'pre':
          const preText = node.textContent || '';
          const language = node.getAttribute('data-language') ||
                          node.getAttribute('data-lang') ||
                          '';
          const codeBlock = language
            ? `\\\`${language}\n${preText}\n\\\``
            : `\`\`\`\n${preText}\n\`\`\``;
          return `\n${codeBlock}\n\n`;

        case 'code':
          const parent = node.parentElement;
          // pre 内の code は already handled
          if (parent && parent.tagName.toLowerCase() === 'pre') {
            return node.textContent || '';
          }
          const codeText = node.textContent || '';
          return `\`${codeText}\``;

        case 'ul':
          const ulItems = Array.from(node.querySelectorAll(':scope > li')).map(li => {
            const liText = transformNode(li).trim();
            return `- ${liText}`;
          }).join('\n');
          return `\n${ulItems}\n\n`;

        case 'ol':
          const olItems = Array.from(node.querySelectorAll(':scope > li')).map((li, index) => {
            const liText = transformNode(li).trim();
            return `${index + 1}. ${liText}`;
          }).join('\n');
          return `\n${olItems}\n\n`;

        case 'li':
          return transformChildren(node);

        case 'table':
          return transformTable(node);

        case 'div':
        case 'section':
        case 'article':
        case 'span':
        case 'main':
        case 'body':
        case 'html':
          return transformChildren(node);

        default:
          return transformChildren(node);
      }
    }

    return '';
  }

  /**
   * 子要素を変換して結合
   */
  function transformChildren(element) {
    return Array.from(element.childNodes)
      .map(node => transformNode(node))
      .join('');
  }

  /**
   * テーブルを変換
   */
  function transformTable(table) {
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length === 0) return '';

    const extractCells = (row, tagName) => {
      return Array.from(row.querySelectorAll(tagName))
        .map(cell => {
          const text = transformChildren(cell).trim();
          return text || ' ';
        });
    };

    // ヘッダー行の推定
    let headerRow = rows.find(r => r.querySelector('th')) || rows[0];
    let dataRows = rows.filter(r => r !== headerRow);

    const headers = extractCells(headerRow, 'th');
    const bodyRows = dataRows.map(row => extractCells(row, 'td'));

    if (headers.length === 0) return '';

    // Markdown テーブル形式
    const headerLine = '| ' + headers.join(' | ') + ' |';
    const separatorLine = '| ' + headers.map(() => '---').join(' | ') + ' |';

    const bodyLines = bodyRows.map(row => '| ' + row.join(' | ') + ' |');

    return '\n' + [headerLine, separatorLine, ...bodyLines].join('\n') + '\n\n';
  }

  /**
   * HTML を Markdown に変換
   */
  function htmlToMarkdown(html) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = html;

    // 除外要素を再帰的に削除
    removeExcludedElements(wrapper);

    const markdown = transformNode(wrapper).trim();

    // 余分な空白を整理
    return markdown
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\s+|\s+$/g, '');
  }

  /**
   * 除外要素を再帰的に削除
   */
  function removeExcludedElements(element) {
    const children = Array.from(element.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        if (shouldExcludeElement(child)) {
          element.removeChild(child);
        } else {
          removeExcludedElements(child);
        }
      }
    }
  }

  // ==================== クリップボード処理 ====================

  /**
   * テキストをクリップボードにコピー
   */
  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.error('クリップボードへのコピーに失敗しました:', err);

      // フォールバック：textarea を使用
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        return true;
      } catch (fallbackErr) {
        console.error('フォールバックでもコピーに失敗しました:', fallbackErr);
        return false;
      }
    }
  }

  // ==================== 設定 UI ====================

  /**
   * 設定パネルを表示
   */
  function showSettingsPanel(onSave, onCancel) {
    // 既存のモーダルを削除
    const existingModal = document.querySelector('.mc-settings-modal');
    if (existingModal) {
      existingModal.remove();
    }

    // 設定を読み込む
    const config = loadConfig();

    // モーダル背景を作成
    const overlay = document.createElement('div');
    Object.assign(overlay.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100%',
      height: '100%',
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      zIndex: '999998',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    });

    // モーダル本体
    const modal = document.createElement('div');
    modal.className = 'mc-settings-modal';
    Object.assign(modal.style, {
      backgroundColor: '#ffffff',
      borderRadius: '8px',
      padding: '24px',
      minWidth: '320px',
      maxWidth: '480px',
      boxShadow: '0 8px 32px rgba(0, 0, 0, 0.2)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: '14px',
      color: '#333'
    });

    // タイトル
    const title = document.createElement('h3');
    title.textContent = 'Markdown クリップ設定';
    title.style.margin = '0 0 20px 0';
    title.style.fontSize = '18px';
    title.style.fontWeight = '600';

    // チェックボックス項目
    const includeImagesRow = document.createElement('div');
    includeImagesRow.style.marginBottom = '20px';
    const includeImagesCheckbox = document.createElement('input');
    includeImagesCheckbox.type = 'checkbox';
    includeImagesCheckbox.id = 'mc-include-images';
    includeImagesCheckbox.checked = config.includeImages !== false;
    includeImagesCheckbox.style.marginRight = '10px';
    const includeImagesLabel = document.createElement('label');
    includeImagesLabel.htmlFor = 'mc-include-images';
    includeImagesLabel.textContent = '画像のリンクを含める';
    includeImagesLabel.style.cursor = 'pointer';
    includeImagesRow.appendChild(includeImagesCheckbox);
    includeImagesRow.appendChild(includeImagesLabel);

    // 除外セレクタ項目
    const excludeSelectorsRow = document.createElement('div');
    excludeSelectorsRow.style.marginBottom = '24px';
    const excludeSelectorsLabel = document.createElement('label');
    excludeSelectorsLabel.htmlFor = 'mc-exclude-selectors';
    excludeSelectorsLabel.textContent = '除外するセレクタ（カンマ区切り）';
    excludeSelectorsLabel.style.display = 'block';
    excludeSelectorsLabel.style.marginBottom = '8px';
    excludeSelectorsLabel.style.fontWeight = '500';
    const excludeSelectorsInput = document.createElement('input');
    excludeSelectorsInput.type = 'text';
    excludeSelectorsInput.id = 'mc-exclude-selectors';
    excludeSelectorsInput.placeholder = '.ads, .advertisement, .sns-share';
    excludeSelectorsInput.style.width = '100%';
    excludeSelectorsInput.style.padding = '10px';
    excludeSelectorsInput.style.border = '1px solid #ddd';
    excludeSelectorsInput.style.borderRadius = '4px';
    excludeSelectorsInput.style.fontSize = '13px';
    excludeSelectorsInput.style.boxSizing = 'border-box';
    // 既存の設定を読み込む
    const currentSelectors = config.excludeSelectors || [];
    excludeSelectorsInput.value = currentSelectors.join(', ');

    excludeSelectorsRow.appendChild(excludeSelectorsLabel);
    excludeSelectorsRow.appendChild(excludeSelectorsInput);

    // ボタンエリア
    const buttonRow = document.createElement('div');
    buttonRow.style.display = 'flex';
    buttonRow.style.justifyContent = 'flex-end';
    buttonRow.style.gap = '12px';

    const cancelButton = document.createElement('button');
    cancelButton.textContent = 'キャンセル';
    cancelButton.style.padding = '8px 16px';
    cancelButton.style.border = '1px solid #ddd';
    cancelButton.style.borderRadius = '4px';
    cancelButton.style.backgroundColor = '#fff';
    cancelButton.style.cursor = 'pointer';
    cancelButton.style.fontSize = '13px';

    const saveButton = document.createElement('button');
    saveButton.textContent = '保存して戻る';
    saveButton.style.padding = '8px 16px';
    saveButton.style.border = 'none';
    saveButton.style.borderRadius = '4px';
    saveButton.style.backgroundColor = '#007bff';
    saveButton.style.color = '#fff';
    saveButton.style.cursor = 'pointer';
    saveButton.style.fontSize = '13px';

    buttonRow.appendChild(cancelButton);
    buttonRow.appendChild(saveButton);

    // モーダルに追加
    modal.appendChild(title);
    modal.appendChild(includeImagesRow);
    modal.appendChild(excludeSelectorsRow);
    modal.appendChild(buttonRow);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    // イベントハンドラ
    const handleClose = (save) => {
      overlay.remove();
      if (save && onSave) {
        const newConfig = {
          includeImages: includeImagesCheckbox.checked,
          excludeSelectors: excludeSelectorsInput.value
            .split(',')
            .map(s => s.trim())
            .filter(s => s)
        };
        onSave(newConfig);
      } else if (onCancel) {
        onCancel();
      }
    };

    cancelButton.addEventListener('click', () => handleClose(false));
    saveButton.addEventListener('click', () => handleClose(true));

    // 背景クリックでキャンセル
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        handleClose(false);
      }
    });

    // ESC キーでキャンセル
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        handleClose(false);
        document.removeEventListener('keydown', handleEsc);
      }
    };
    document.addEventListener('keydown', handleEsc);
  }

  // ==================== Toast 通知 ====================

  /**
   * Toast 通知を表示
   */
  function showToast(message) {
    // 既存の Toast を削除
    const existingToast = document.querySelector('.mc-toast');
    if (existingToast) {
      existingToast.remove();
    }

    // Toast 要素を作成
    const toast = document.createElement('div');
    toast.className = 'mc-toast';
    toast.textContent = message;

    // インラインスタイルで表示
    Object.assign(toast.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      backgroundColor: '#323232',
      color: '#ffffff',
      padding: '12px 24px',
      borderRadius: '6px',
      fontSize: '14px',
      zIndex: '999999',
      opacity: '0',
      transition: 'opacity 0.3s ease',
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
      fontWeight: '500'
    });

    document.body.appendChild(toast);

    // アニメーション
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
    });

    // 3 秒後に削除
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => {
        toast.remove();
      }, 300);
    }, 3000);
  }

  // ==================== メイン処理 ====================

  /**
   * コンテンツを抽出してクリップボードにコピー
   */
  async function extractAndCopy() {
    try {
      // 1. 本文コンテンツを特定
      const contentElement = findMainContent();

      // 2. HTML を取得
      const html = contentElement.innerHTML;

      // 3. Markdown に変換
      const markdown = htmlToMarkdown(html);

      // 空の場合は body 全体を使用
      if (!markdown.trim()) {
        const fallbackContent = document.body.querySelector('article, main, #content, #main, .post-body, .entry-content') || document.body;
        const fallbackHtml = fallbackContent.innerHTML;
        const fallbackMarkdown = htmlToMarkdown(fallbackHtml);
        await copyToClipboard(fallbackMarkdown);
        showToast('Markdown をコピーしました');
        return;
      }

      // 4. クリップボードにコピー
      const success = await copyToClipboard(markdown);

      // 5. 通知表示
      if (success) {
        showToast('Markdown をコピーしました');
      } else {
        showToast('コピーに失敗しました');
      }
    } catch (error) {
      console.error('エラーが発生しました:', error);
      showToast('エラーが発生しました');
    }
  }

  /**
   * メイン処理（設定 UI 表示）
   */
  function main() {
    try {
      // 設定パネルを表示
      showSettingsPanel(
        // 保存時のコールバック
        (config) => {
          if (saveConfig(config)) {
            showToast('設定を保存しました');
            // 設定保存後にコンテンツを抽出
            extractAndCopy();
          } else {
            showToast('設定の保存に失敗しました');
          }
        },
        // キャンセル時のコールバック
        () => {
          showToast('キャンセルしました');
        }
      );
    } catch (error) {
      console.error('エラーが発生しました:', error);
      showToast('エラーが発生しました');
    }
  }

  // 実行
  main();

})();
