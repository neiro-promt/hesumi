import { useEffect, useRef } from "react";
import Phaser from "phaser";

class CompanionScene extends Phaser.Scene {
  constructor() { super("companion"); }
  create() {
    const g = this.add.graphics();
    const cx = this.scale.width / 2;
    const cy = this.scale.height / 2 + 8;
    // Soft pixel-art shadow and a small original egg-shaped companion.
    g.fillStyle(0x30294b, 0.22);
    g.fillEllipse(cx, cy + 74, 150, 22);
    g.fillStyle(0xf6c8a9, 1);
    g.fillRoundedRect(cx - 52, cy - 54, 104, 116, 34);
    g.fillStyle(0xffe4c9, 1);
    g.fillRoundedRect(cx - 42, cy - 45, 84, 96, 29);
    g.fillStyle(0x302747, 1);
    g.fillCircle(cx - 18, cy + 2, 4);
    g.fillCircle(cx + 18, cy + 2, 4);
    g.lineStyle(3, 0xb86f76, 1);
    g.beginPath(); g.arc(cx, cy + 15, 7, 0.2, Math.PI - 0.2, false); g.strokePath();
    g.fillStyle(0xf2a4a0, 0.7);
    g.fillCircle(cx - 30, cy + 17, 7);
    g.fillCircle(cx + 30, cy + 17, 7);
    g.fillStyle(0xffd66e, 1);
    g.fillTriangle(cx - 10, cy - 48, cx - 22, cy - 70, cx - 2, cy - 57);
    g.fillTriangle(cx + 10, cy - 48, cx + 22, cy - 70, cx + 2, cy - 57);
    this.tweens.add({ targets: g, y: -5, duration: 1250, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    this.add.text(cx, 22, "✦", { fontSize: "18px", color: "#e8b86b" }).setOrigin(0.5);
  }
}

export default function PetScene() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const game = new Phaser.Game({
      type: Phaser.CANVAS,
      width: 320,
      height: 220,
      transparent: true,
      parent: host.current,
      scene: CompanionScene,
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      render: { antialias: false, pixelArt: true }
    });
    return () => game.destroy(true);
  }, []);
  return <div className="pet-scene" ref={host} />;
}
