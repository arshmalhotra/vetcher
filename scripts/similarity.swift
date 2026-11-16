// Pairwise visual distance between photos, using Apple's Vision "feature print" (macOS only).
// Reads {"<group>": ["/path/a.jpg", ...], ...} on stdin and writes {"<group>": [[distance, ...], ...]} to stdout.
// Smaller distance = more alike. Unreadable images get -1 in their row and column.
//
//   swiftc -O scripts/similarity.swift -o scripts/.similarity   (scripts/pick-distinct.mjs does this for you)

import Foundation
import Vision

func featurePrint(_ path: String) -> VNFeaturePrintObservation? {
    let request = VNGenerateImageFeaturePrintRequest()
    let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path), options: [:])
    do {
        try handler.perform([request])
        return request.results?.first as? VNFeaturePrintObservation
    } catch {
        return nil
    }
}

let input = FileHandle.standardInput.readDataToEndOfFile()
guard let groups = try? JSONSerialization.jsonObject(with: input) as? [String: [String]] else {
    FileHandle.standardError.write("expected a JSON object of string arrays on stdin\n".data(using: .utf8)!)
    exit(1)
}

var out: [String: [[Double]]] = [:]
for (group, paths) in groups {
    let prints = paths.map(featurePrint)
    var matrix = Array(repeating: Array(repeating: 0.0, count: paths.count), count: paths.count)
    for i in 0..<paths.count {
        for j in (i + 1)..<max(i + 1, paths.count) {
            var d: Float = -1
            if let a = prints[i], let b = prints[j] {
                if (try? a.computeDistance(&d, to: b)) == nil { d = -1 }
            }
            matrix[i][j] = Double(d)
            matrix[j][i] = Double(d)
        }
    }
    out[group] = matrix
}

let data = try JSONSerialization.data(withJSONObject: out)
FileHandle.standardOutput.write(data)
