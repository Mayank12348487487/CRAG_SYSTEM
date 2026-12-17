import { memo } from 'react'
import { Handle, Position } from 'reactflow'
import {
  AlertCircle,
  Brain,
  Cpu,
  Database,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  Scale,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import './Nodes.css'

const nodeConfig = {
  retrieve: {
    label: 'Retrieve',
    Icon: Search,
    desc: 'Fetch top-K chunks from local vector store',
    color: '#e07a3c',
    glow: 'rgba(224,122,60,0.35)',
  },
  grade: {
    label: 'Grade Docs',
    Icon: Scale,
    desc: 'LLM filters chunks per document',
    color: '#2dd4bf',
    glow: 'rgba(45,212,191,0.35)',
  },
  rewrite: {
    label: 'Web Search',
    Icon: Globe,
    desc: 'Tavily web search fallback',
    color: '#e76f51',
    glow: 'rgba(231,111,81,0.35)',
  },
  generate: {
    label: 'Generate',
    Icon: Sparkles,
    desc: 'Synthesize grounded answer',
    color: '#f4a261',
    glow: 'rgba(244,162,97,0.35)',
  },
  memory: {
    label: 'Memory',
    Icon: Brain,
    desc: 'Short & long-term SQLite context',
    color: '#8c96a8',
    glow: 'rgba(140,150,168,0.35)',
  },
  input: {
    label: 'User Input',
    Icon: MessageSquare,
    desc: 'Question from operator',
    color: '#f4a261',
    glow: 'rgba(244,162,97,0.35)',
  },
  output: {
    label: 'Output',
    Icon: Upload,
    desc: 'Delivered response',
    color: '#2dd4bf',
    glow: 'rgba(45,212,191,0.35)',
  },
  pdf: {
    label: 'PDF Document',
    Icon: FileText,
    desc: 'Scoped PDF document',
    color: '#e07a3c',
    glow: 'rgba(224,122,60,0.35)',
  },
  image: {
    label: 'Image (OCR)',
    Icon: ImageIcon,
    desc: 'OCR extracted image',
    color: '#2dd4bf',
    glow: 'rgba(45,212,191,0.35)',
  },
  vectorStore: {
    label: 'Vector Store',
    Icon: Database,
    desc: 'Per-user isolated index',
    color: '#2dd4bf',
    glow: 'rgba(45,212,191,0.35)',
  },
  llm: {
    label: 'CRAG Engine',
    Icon: Cpu,
    desc: 'DeepSeek · Tavily · SQLite',
    color: '#f4a261',
    glow: 'rgba(244,162,97,0.35)',
  },
}

function CRAGNode({ data, selected }) {
  const cfg = nodeConfig[data.type] || nodeConfig.pdf
  const Icon = cfg.Icon || AlertCircle
  const isActive = data.active || false

  return (
    <div
      className={`crag-node ${selected ? 'selected' : ''} ${isActive ? 'active' : ''}`}
      style={{
        '--node-color': data.color || cfg.color,
        '--node-glow': data.glow || cfg.glow,
      }}
      title={data.fullLabel || ''}
    >
      <div className="node-top-bar" />
      <Handle type="target" position={Position.Left} className="node-handle" />

      <div className="node-header">
        <span className="node-icon-badge">
          <Icon size={15} />
        </span>
        <span className="node-label">{data.label || cfg.label}</span>
        {(data.type === 'pdf' || data.type === 'image') && data.onDelete && (
          <button
            className="node-delete-btn"
            onClick={(e) => {
              e.stopPropagation()
              data.onDelete(data.fullLabel)
            }}
            title="Remove document"
          >
            <X size={11} />
          </button>
        )}
        {isActive && <span className="node-pulse" />}
      </div>

      <p className="node-desc">{data.desc || cfg.desc}</p>

      {data.log && (
        <div className="node-log">
          <span className="log-dot" />
          <span>{data.log}</span>
        </div>
      )}

      <Handle type="source" position={Position.Right} className="node-handle" />
    </div>
  )
}

export default memo(CRAGNode)
export { nodeConfig }
