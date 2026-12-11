import React, { useState, useEffect, useMemo } from 'react';
import { findUnlinkedMentions } from '../utils/linkUtils';

const MENTIONS_PER_BATCH = 100;

const LinkPanel = ({
    activeFile,
    allFiles,
    linkGraph,
    currentText,
    onOpenLink,
    onInsertLink
}) => {
    const [activeTab, setActiveTab] = useState('mentions'); // 'mentions' or 'backlinks'
    const [scan, setScan] = useState(null);
    const [visibleCount, setVisibleCount] = useState(MENTIONS_PER_BATCH);
    const hasInput = Boolean(activeFile && currentText && allFiles?.length);
    const scanIsCurrent = scan && scan.text === currentText && scan.file === activeFile && scan.files === allFiles;
    const mentions = scanIsCurrent ? scan.mentions : [];
    const isScanning = hasInput && !scanIsCurrent;

    // Get backlinks for current file
    const backlinks = useMemo(() => {
        if (!activeFile || !activeFile.name || !linkGraph || !(linkGraph instanceof Map)) return [];
        const currentPath = activeFile.path;
        const currentName = activeFile.name.replace(/\.[^/.]+$/, ""); // remove extension
        const incoming = [];

        // Iterate over all files in graph
        for (const [path, node] of linkGraph.entries()) {
            if (node.outLinks && Array.isArray(node.outLinks) && node.outLinks.includes(currentPath)) {
                // Find file object
                const file = allFiles?.find(f => f.path === path);
                if (file) {
                    // Extract context
                    let context = '';
                    if (file.content) {
                        try {
                            // Simple regex to find [[currentName]] or [[currentName|Label]]
                            // key: escape special chars in filename just in case
                            const escapedName = currentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                            const regex = new RegExp(`\\[\\[${escapedName}(?:\\|.*?)?\\]\\]`, 'i');
                            const match = regex.exec(file.content);
                            if (match) {
                                const start = Math.max(0, match.index - 30);
                                const end = Math.min(file.content.length, match.index + match[0].length + 30);
                                context = (start > 0 ? '...' : '') +
                                    file.content.substring(start, end).replace(/\n/g, ' ') +
                                    (end < file.content.length ? '...' : '');
                            }
                        } catch (e) {
                            console.error('Error extracting backlink context:', e);
                        }
                    }

                    incoming.push({ ...file, context });
                }
            }
        }
        return incoming;
    }, [activeFile, linkGraph, allFiles]);

    useEffect(() => {
        if (!hasInput) return;
        const timer = setTimeout(() => {
            setScan({ text: currentText, file: activeFile, files: allFiles,
                mentions: findUnlinkedMentions(currentText, allFiles) });
            setVisibleCount(MENTIONS_PER_BATCH);
        }, 1000);
        return () => clearTimeout(timer);
    }, [hasInput, activeFile, currentText, allFiles]);

    if (!activeFile) {
        return <div className="link-panel-empty">ファイルを開くとリンク情報が表示されます</div>;
    }

    return (
        <div className="link-panel">
            <div className="link-panel-tabs">
                <button
                    className={`link-tab ${activeTab === 'mentions' ? 'active' : ''}`}
                    onClick={() => setActiveTab('mentions')}
                >
                    未リンク ({mentions.length})
                </button>
                <button
                    className={`link-tab ${activeTab === 'backlinks' ? 'active' : ''}`}
                    onClick={() => setActiveTab('backlinks')}
                >
                    被リンク ({backlinks.length})
                </button>
            </div>

            <div className="link-panel-content">
                {activeTab === 'mentions' && (
                    <div className="mentions-list">
                        {isScanning ? (
                            <div className="loading">スキャン中...</div>
                        ) : mentions.length === 0 ? (
                            <div className="empty-state">未リンクの言及はありません</div>
                        ) : (
                            mentions.slice(0, visibleCount).map(mention => (
                                <div key={mention.index} className="mention-item">
                                    <div className="mention-header">
                                        <span className="mention-term">{mention.term}</span>
                                        <button
                                            className="link-btn"
                                            onClick={() => onInsertLink(mention.term, mention.index, scan.text)}
                                        >
                                            リンクする
                                        </button>
                                    </div>
                                    <div className="mention-context">{mention.context}</div>
                                </div>
                            ))
                        )}
                        {mentions.length > visibleCount && (
                            <button className="link-btn" onClick={() => setVisibleCount(count => count + MENTIONS_PER_BATCH)}>
                                さらに表示（残り{(mentions.length - visibleCount).toLocaleString()}件）
                            </button>
                        )}
                    </div>
                )}

                {activeTab === 'backlinks' && (
                    <div className="backlinks-list">
                        {backlinks.length === 0 ? (
                            <div className="empty-state">このノートへのリンクはありません</div>
                        ) : (
                            backlinks.map((file, i) => (
                                <div
                                    key={i}
                                    className="backlink-item"
                                    onClick={() => onOpenLink(file.path)}
                                >
                                    <div className="backlink-header">
                                        <span className="file-icon">📄</span>
                                        <span className="file-name">{(file.name || '').replace(/\.[^/.]+$/, "")}</span>
                                    </div>
                                    {file.context && (
                                        <div className="backlink-context" style={{ fontSize: '0.85em', color: '#666', marginTop: '4px', paddingLeft: '20px', fontStyle: 'italic' }}>
                                            {file.context}
                                        </div>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default LinkPanel;
