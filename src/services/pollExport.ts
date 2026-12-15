import writeExcelFile from 'write-excel-file/browser'
import { pollWinners, type PollBoard } from './pollService'

export async function exportPollResults(board: PollBoard) {
  if (!board.closedAt) throw new Error('Cierra la votación para exportar los resultados.')

  const header = (labels: string[]) => labels.map(value => ({
    value, fontWeight: 'bold' as const, backgroundColor: '#E6DFFB',
  }))
  const summary = [header(['Postulación', 'Modalidad', 'Estado', 'Ganadores', 'Total de votos', 'ID de postulación', 'Enlace de la postulación'])]
  const details = [header(['Postulación', 'Opción', 'Votos', 'Ganadora', 'ID de postulación', 'Enlace de la opción'])]
  const summaryRows = board.polls.map(poll => {
    const winners = pollWinners(poll)
    return [
      poll.title,
      poll.allowMultiple ? 'Múltiple' : 'Única',
      winners.length === 0 ? 'Sin votos' : winners.length === 1 ? 'Ganadora' : 'Empate',
      winners.map(option => option.label).join(', '),
      poll.options.reduce((total, option) => total + (option.votes ?? 0), 0),
      poll.id,
      poll.url ?? '',
    ]
  })
  const detailRows = board.polls.flatMap(poll => {
    const winners = new Set(pollWinners(poll).map(option => option.id))
    return poll.options.map(option => [
      poll.title, option.label, option.votes ?? 0, winners.has(option.id) ? 'Sí' : 'No', poll.id, option.url ?? '',
    ])
  })

  await writeExcelFile([
    { sheet: 'Resumen', data: [...summary, ...summaryRows], columns: [34, 15, 15, 42, 18, 40, 42].map(width => ({ width })) },
    { sheet: 'Resultados por opción', data: [...details, ...detailRows], columns: [34, 34, 12, 14, 40, 42].map(width => ({ width })) },
  ]).toFile(`emperium-votaciones-${board.closedAt.slice(0, 10)}.xlsx`)
}
