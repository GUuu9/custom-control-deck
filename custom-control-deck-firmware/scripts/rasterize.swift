// Regenerate Material Icons mask data with AppKit, without installing an SVG library.
import AppKit

let size = 38
for path in CommandLine.arguments.dropFirst() {
    let svg = try String(contentsOfFile: path, encoding: .utf8)
        .replacingOccurrences(of: "currentColor", with: "#ffffff")
        .replacingOccurrences(of: "width=\"24\"", with: "width=\"38\"")
        .replacingOccurrences(of: "height=\"24\"", with: "height=\"38\"")
    guard let image = NSImage(data: Data(svg.utf8)),
          let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
             bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
             colorSpaceName: .deviceRGB, bytesPerRow: 4*size, bitsPerPixel: 32),
          let context = NSGraphicsContext(bitmapImageRep: bitmap) else { fatalError(path) }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    image.draw(in: NSRect(x: 0, y: 0, width: size, height: size), from: .zero, operation: .copy, fraction: 1)
    NSGraphicsContext.restoreGraphicsState()
    let alpha = (0..<(size*size)).map { bitmap.bitmapData![4*$0+3] }
    precondition(alpha.contains { $0 > 200 } && alpha[0] == 0, path)
    FileHandle.standardOutput.write(Data(alpha))
}
