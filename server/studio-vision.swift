import Foundation
import Vision
import ImageIO

// Local-only, downsample before measuring. Never return raw landmark coordinates.
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
 kCGImageSourceCreateThumbnailWithTransform:true,kCGImageSourceThumbnailMaxPixelSize:1024]
guard let src = CGImageSourceCreateWithURL(url as CFURL,nil),
 let image = CGImageSourceCreateThumbnailAtIndex(src,0,opts as CFDictionary) else { exit(1) }
if CommandLine.arguments[2] == "photo" {
 let request = VNDetectFaceLandmarksRequest()
 try VNImageRequestHandler(cgImage:image).perform([request])
 let faces = request.results ?? []
 guard faces.count == 1, let face = faces.first, let pts = face.landmarks,
 let lips = pts.outerLips, let left = pts.leftEye, let right = pts.rightEye else {
   print(faces.count > 1 ? "多人入镜，请改用单人照片" : "未识别清晰五官，请改用清晰正面照"); exit(0)
 }
 func span(_ region: VNFaceLandmarkRegion2D) -> CGFloat {
   let x = region.normalizedPoints.map{$0.x}
   return (x.max() ?? 0) - (x.min() ?? 0)
 }
 let width = face.boundingBox.width * CGFloat(image.width)
 let height = face.boundingBox.height * CGFloat(image.height)
 let ratio = width / height
 let turn = (face.yaw?.doubleValue ?? 0) * 180 / Double.pi
 let pose = abs(turn) < 12 ? "近正面" : "偏侧面"
 let shape = ratio < 0.73 ? "偏长" : ratio > 0.87 ? "偏宽" : "中等宽度"
 print("单人\(pose)，面部轮廓\(shape)，嘴宽约占脸宽\(Int(span(lips)*100))%，单眼宽约占\(Int((span(left)+span(right))*50))%。保留照片中的眉弓、发际线、鼻尖、嘴角和下颌转折。")
} else {
 let n = 96
 var px = [UInt8](repeating:0,count:n*n*4)
 px.withUnsafeMutableBytes { raw in
   let ctx = CGContext(data:raw.baseAddress,width:n,height:n,bitsPerComponent:8,bytesPerRow:n*4,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
   ctx.draw(image,in:CGRect(x:0,y:0,width:n,height:n))
 }
 var border = [Int](), light = [Int]()
 for y in 0..<n { for x in 0..<n {
   let k = (y*n+x)*4
   if px[k+3]<128 {continue}
   light.append((Int(px[k])*3+Int(px[k+1])*6+Int(px[k+2]))/10)
   if x<4 || x>=n-4 {border.append(k)}
 }}
 func channel(_ c:Int)->Int {
   let values = border.map{Int(px[$0+c])}.sorted()
   return values.isEmpty ? 0 : values[values.count/2]
 }
 let tone = channel(0)-channel(2)
 let color = border.isEmpty ? "沿用母版透明背景" : String(format:"边缘主色 #%02X%02X%02X，%@",channel(0),channel(1),channel(2),tone>10 ? "偏暖" : tone < -10 ? "偏冷" : "中性")
 light.sort()
 let range = light.isEmpty ? 0 : light[light.count*9/10]-light[light.count/10]
 print("\(color)，\(range>130 ? "明暗层次分明" : "明暗过渡柔和")。依照母版的轮廓、材质颗粒、主光方向与接触阴影，色值仅作配色参考。")
}
