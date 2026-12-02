import os
from PIL import Image, ImageDraw, ImageFont

os.makedirs('d:/x_rea/nexus/backend/media_files/uploads/sample', exist_ok=True)

# 1. Tech & Quantum Computing News Image (1200x675)
img1 = Image.new('RGB', (1200, 675), color=(15, 23, 42))
draw1 = ImageDraw.Draw(img1)

# Draw decorative gradients / tech grid
for y in range(0, 675, 40):
    draw1.line([(0, y), (1200, y)], fill=(30, 41, 59), width=1)
for x in range(0, 1200, 40):
    draw1.line([(x, 0), (x, 675)], fill=(30, 41, 59), width=1)

# Glowing circle / accent
draw1.ellipse([450, 150, 750, 450], outline=(108, 71, 255), width=6)
draw1.ellipse([500, 200, 700, 400], fill=(108, 71, 255))
draw1.text((100, 80), "NEXUS BREAKING TECH NEWS", fill=(108, 71, 255))
draw1.text((100, 520), "QUANTUM SUPERCONDUCTIVITY BREAKTHROUGH: 100x ERROR SUPPRESSION", fill=(255, 255, 255))
draw1.text((100, 570), "Next-gen topological qubits achieve coherence milestone in peer-reviewed trial", fill=(148, 163, 184))

img1.save('d:/x_rea/nexus/backend/media_files/uploads/sample/quantum_tech_news.png', 'PNG')

# 2. AI Agents & Intelligence News Image (1200x675)
img2 = Image.new('RGB', (1200, 675), color=(10, 15, 30))
draw2 = ImageDraw.Draw(img2)
for i in range(12):
    r = 50 + i * 25
    draw2.ellipse([600 - r, 337 - r, 600 + r, 337 + r], outline=(79, 70, 229, 120), width=2)
draw2.text((100, 80), "GLOBAL AI RESEARCH UPDATE", fill=(56, 189, 248))
draw2.text((100, 520), "AUTONOMOUS MULTI-AGENT SWARMS DEPLOYED IN PRODUCTION", fill=(255, 255, 255))
draw2.text((100, 570), "New benchmarks demonstrate zero-shot complex workflow orchestration across services", fill=(148, 163, 184))

img2.save('d:/x_rea/nexus/backend/media_files/uploads/sample/ai_agents_news.png', 'PNG')
print("Sample images created successfully!")
