export function receiveJsonLines(stream, receive, onError) {
  let buffer = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    buffer += chunk
    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline)
      buffer = buffer.slice(newline + 1)
      newline = buffer.indexOf('\n')
      if (!line) continue
      try {
        void receive(JSON.parse(line)).catch(onError)
      } catch (error) {
        onError(error)
      }
    }
  })
}
