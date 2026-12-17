import { useCallback, useEffect, useState, useRef } from 'react'
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  BackgroundVariant,
} from 'reactflow'
import 'reactflow/dist/style.css'
import { AlertTriangle, Plus } from 'lucide-react'
import CRAGNode, { nodeConfig } from './CRAGNode'
import BubbleEdge from './BubbleEdge'
import { PipelineStage3D, CoreTelemetry3D } from '../Three/PipelineStage3D'
import { useChatStore } from '../../store'
import api from '../../api'
import { toast } from 'react-hot-toast'
import './WorkflowCanvas.css'

const nodeTypes = { cragNode: CRAGNode }
const edgeTypes = { bubble: BubbleEdge }

const defaultEdgeStyle = {
  stroke: 'rgba(243, 239, 230, 0.22)',
  strokeWidth: 1.8,
}

const defaultEdgeProps = {
  type: 'bubble',
  style: defaultEdgeStyle,
}

const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tif', '.tiff']
const isImageDoc = (name = '') => IMAGE_EXTS.some((ext) => name.toLowerCase().endsWith(ext))

const makeNodes = (documents = [], isLoading = false, stepLog = []) => {
  const nodes = []
  const startX = 110
  const startY = 110

  const vectorY = documents.length > 0 ? startY + ((documents.length - 1) * 145) / 2 : startY
  const colors = ['#e07a3c', '#2dd4bf', '#f4a261', '#e76f51', '#8c96a8']

  documents.forEach((doc, idx) => {
    const shortName = doc.length > 20 ? doc.slice(0, 17) + '...' : doc
    nodes.push({
      id: `pdf-${idx}`,
      type: 'cragNode',
      position: { x: startX, y: startY + idx * 145 },
      data: {
        type: isImageDoc(doc) ? 'image' : 'pdf',
        label: shortName,
        color: colors[idx % colors.length],
        fullLabel: doc,
      },
    })
  })

  const latestStep = stepLog[stepLog.length - 1]
  nodes.push({
    id: 'vector',
    type: 'cragNode',
    position: { x: 460, y: vectorY },
    data: {
      type: 'vectorStore',
      label: 'Vector Store',
      desc: `${documents.length} doc${documents.length === 1 ? '' : 's'} indexed (OCR)`,
      active: isLoading,
    },
  })

  nodes.push({
    id: 'llm',
    type: 'cragNode',
    position: { x: 810, y: vectorY },
    data: {
      type: 'llm',
      label: 'CRAG Engine',
      desc: 'DeepSeek · Tavily · SQLite',
      active: isLoading,
      log: latestStep ? `${latestStep.node}: ${latestStep.log}` : '',
    },
  })

  return nodes
}

const makeEdges = (documents = []) => {
  const edges = []
  documents.forEach((_, idx) => {
    edges.push({
      id: `e-pdf-${idx}-vector`,
      source: `pdf-${idx}`,
      target: 'vector',
      ...defaultEdgeProps,
    })
  })

  edges.push({
    id: 'e-vector-llm',
    source: 'vector',
    target: 'llm',
    ...defaultEdgeProps,
  })

  return edges
}

export default function WorkflowCanvas() {
  const { documents, setDocuments, isLoading, stepLog } = useChatStore()
  const [confirmDelete, setConfirmDelete] = useState(null)

  const fetchDocs = useCallback(async () => {
    try {
      const { data } = await api.get('/chat/documents')
      setDocuments(data.documents || [])
    } catch (e) {
      console.error(e)
    }
  }, [setDocuments])

  const handleDeleteDocument = useCallback((filename) => {
    setConfirmDelete(filename)
  }, [])

  const executeDelete = async () => {
    if (!confirmDelete) return
    const filename = confirmDelete
    setConfirmDelete(null)

    const deleteToast = toast.loading(`Removing ${filename}...`)
    try {
      await api.delete(`/chat/documents/${encodeURIComponent(filename)}`)
      toast.success(`${filename} removed`, { id: deleteToast })
      await fetchDocs()
    } catch (err) {
      console.error(err)
      toast.error(`Failed to remove ${filename}`, { id: deleteToast })
    }
  }

  const createNodes = useCallback(
    (docs, loading, steps) => {
      const baseNodes = makeNodes(docs, loading, steps)
      return baseNodes.map((node) => {
        if (node.data.type === 'pdf' || node.data.type === 'image') {
          return {
            ...node,
            data: {
              ...node.data,
              onDelete: handleDeleteDocument,
            },
          }
        }
        return node
      })
    },
    [handleDeleteDocument],
  )

  const [nodes, setNodes, onNodesChange] = useNodesState(createNodes(documents, isLoading, stepLog))
  const [edges, setEdges, onEdgesChange] = useEdgesState(makeEdges(documents))
  const [isUploading, setIsUploading] = useState(false)

  const fileInputRef = useRef(null)

  useEffect(() => {
    fetchDocs()
  }, [fetchDocs])

  useEffect(() => {
    setNodes(createNodes(documents, isLoading, stepLog))
    setEdges(makeEdges(documents))
  }, [documents, isLoading, stepLog, createNodes, setNodes, setEdges])

  const handleFileUpload = async (e) => {
    const files = e.target.files
    if (!files || files.length === 0) return

    const formData = new FormData()
    let fileCount = 0
    for (let i = 0; i < files.length; i++) {
      const name = files[i].name.toLowerCase()
      if (name.endsWith('.pdf') || IMAGE_EXTS.some((ext) => name.endsWith(ext))) {
        formData.append('files', files[i])
        fileCount++
      }
    }

    if (fileCount === 0) {
      toast.error('Select a PDF or image (.png, .jpg, .webp, .bmp, .tiff).')
      return
    }

    setIsUploading(true)
    const uploadToast = toast.loading(`Extracting text & OCR for ${fileCount} file${fileCount > 1 ? 's' : ''}...`)
    try {
      const { data } = await api.post('/chat/upload', formData)
      toast.success(data.message, { id: uploadToast })
      await fetchDocs()
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to upload files', { id: uploadToast })
    } finally {
      setIsUploading(false)
      e.target.value = ''
    }
  }

  return (
    <div className="canvas-wrapper">
      {/* Live 3D WebGL Spatial Terrain & Shards */}
      <PipelineStage3D active={isLoading || isUploading} />

      {/* 3D Core Telemetry HUD */}
      <div className="telemetry-hud glass-strong">
        <CoreTelemetry3D active={isLoading || isUploading} docCount={documents.length} />
        <div className="telemetry-meta">
          <div className="telemetry-title">
            {isLoading ? 'PIPELINE ACTIVE' : isUploading ? 'INDEXING PDF' : 'CORE STANDBY'}
          </div>
          <div className="telemetry-sub">
            {documents.length} Doc{documents.length === 1 ? '' : 's'} · OCR · SQLite
          </div>
        </div>
      </div>

      {confirmDelete && (
        <div className="modal-backdrop">
          <div className="modal-card glass-strong">
            <div className="modal-icon-wrap">
              <AlertTriangle size={26} />
            </div>
            <h3 className="modal-title">Remove Document</h3>
            <p className="modal-copy">
              Delete <strong>{confirmDelete}</strong> from your vector store? All indexed chunks for this PDF will be removed.
            </p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={executeDelete}>
                Delete PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {isUploading && (
        <div className="upload-overlay">
          <div className="spinner upload-spinner" />
          <span>Running text &amp; OCR extraction...</span>
        </div>
      )}

      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.22 }}
        minZoom={0.35}
        maxZoom={2}
        defaultViewport={{ x: 0, y: 0, zoom: 0.8 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={26} size={1.1} color="rgba(243,239,230,0.12)" />
        <Controls showInteractive={false} />
        <MiniMap
          nodeColor={(n) => n.data?.color || nodeConfig[n.data?.type]?.color || '#e07a3c'}
          maskColor="rgba(11,12,15,0.82)"
        />
      </ReactFlow>

      {/* Floating Hardware Add PDF / Image Dock */}
      <div className="canvas-fab fade-in">
        <input
          type="file"
          multiple
          accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff"
          ref={fileInputRef}
          hidden
          onChange={handleFileUpload}
        />
        <button
          className="btn btn-primary fab-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          title="Upload PDF or image documents"
        >
          {isUploading ? <span className="spinner" /> : <Plus size={18} />}
        </button>
        <span className="fab-label">Add PDF / Image</span>
      </div>
    </div>
  )
}
