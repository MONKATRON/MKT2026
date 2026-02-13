import { Component, OnInit, OnDestroy, ElementRef, ViewChild, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

@Component({
  selector: 'app-landing-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.scss',
})
export class LandingPage implements OnInit, OnDestroy {
  @ViewChild('canvasContainer', { static: true }) canvasContainer!: ElementRef<HTMLDivElement>;

  private scene!: THREE.Scene;
  private camera!: THREE.Camera;
  private renderer!: THREE.WebGLRenderer;
  private animationFrameId?: number;
  
  isLoading = true;
  loadingProgress = 0;

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.initThreeJS();
    this.loadGLTFScene();
  }

  ngOnDestroy(): void {
    // Clean up
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
    
    if (this.renderer) {
      this.renderer.dispose();
    }
    
    window.removeEventListener('resize', this.onWindowResize);
  }

  private initThreeJS(): void {
    // Create scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000); // You can change this color

    // Create renderer with settings optimized for emissive materials
    this.renderer = new THREE.WebGLRenderer({ 
      antialias: true,
      alpha: true 
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0; // Adjust if emissive materials are too bright/dark

    // Append renderer to container
    this.canvasContainer.nativeElement.appendChild(this.renderer.domElement);
    console.log('✓ Renderer initialized and canvas appended');

    // Default lights removed - using lights from GLTF scene
    // Uncomment below if you need fallback lighting:
    // const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    // this.scene.add(ambientLight);
    // const directionalLight = new THREE.DirectionalLight(0xffffff, 1);
    // directionalLight.position.set(5, 5, 5);
    // this.scene.add(directionalLight);

    // Handle window resize
    window.addEventListener('resize', this.onWindowResize.bind(this));
  }

  private loadGLTFScene(): void {
    const loader = new GLTFLoader();

    // Updated path for Angular 17+ public folder
    const gltfPath = '/models/MKT2026.glb';

    loader.load(
      gltfPath,
      // onLoad callback
      (gltf) => {
        console.log('GLTF loaded, analyzing structure...');
        
        // Log what's in the GLTF
        console.log('gltf.cameras:', gltf.cameras);
        console.log('gltf.scene:', gltf.scene);
        
        // Add the scene
        this.scene.add(gltf.scene);

        // Calculate bounding box for reference
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        // Extract camera from GLTF - comprehensive search
        let cameraFound = false;
        const foundCameras: THREE.Camera[] = [];

        // Method 1: Check gltf.cameras array
        if (gltf.cameras && gltf.cameras.length > 0) {
          console.log('✓ Found cameras in gltf.cameras array:', gltf.cameras.length);
          gltf.cameras.forEach((cam, index) => {
            console.log(`  Camera ${index}:`, cam.name, cam.type);
          });
          foundCameras.push(...gltf.cameras);
        } 
        
        // Method 2: Search entire scene hierarchy
        console.log('Searching scene hierarchy for cameras...');
        gltf.scene.traverse((child) => {
          if (child instanceof THREE.Camera) {
            console.log('✓ Found camera in hierarchy:', child.name, 'Type:', child.type);
            foundCameras.push(child);
          } else if (child.type === 'PerspectiveCamera' || child.type === 'OrthographicCamera') {
            console.log('✓ Found camera object:', child.name, 'Type:', child.type);
            foundCameras.push(child as THREE.Camera);
          }
        });

        // Use the first camera found
        if (foundCameras.length > 0) {
          this.camera = foundCameras[0];
          console.log(`✅ Using camera: "${this.camera.name}" (${foundCameras.length} total found)`);
          cameraFound = true;
          
          // Add camera to scene if it's not already there
          if (!this.camera.parent) {
            this.scene.add(this.camera);
            console.log('Added camera to scene');
          }
        }

        // Method 3: Fallback - create default camera
        if (!cameraFound) {
          console.warn('⚠ No camera found in GLTF, creating default camera');
          
          const maxDim = Math.max(size.x, size.y, size.z);
          const fov = 50;
          const cameraDistance = maxDim / (2 * Math.tan((fov * Math.PI) / 360));
          
          this.camera = new THREE.PerspectiveCamera(
            fov,
            window.innerWidth / window.innerHeight,
            0.1,
            cameraDistance * 10
          );
          
          this.camera.position.set(
            center.x + cameraDistance,
            center.y + cameraDistance * 0.5,
            center.z + cameraDistance
          );
          this.camera.lookAt(center);
          this.scene.add(this.camera);
        }

        // Update aspect ratio for the camera
        if (this.camera instanceof THREE.PerspectiveCamera) {
          this.camera.aspect = window.innerWidth / window.innerHeight;
          this.camera.updateProjectionMatrix();
        }

        console.log('Scene loaded successfully:', {
          sceneCenter: center,
          sceneSize: size,
          cameraName: this.camera.name || 'Default',
          cameraPosition: this.camera.position,
          cameraRotation: this.camera.rotation
        });

        // Start animation
        this.animate();

        // Hide preloader with change detection
        console.log('✅ Hiding preloader and showing scene...');
        setTimeout(() => {
          this.isLoading = false;
          this.cdr.detectChanges();
          console.log('Preloader hidden, scene should be visible');
        }, 500);
      },
      // onProgress callback
      (xhr) => {
        if (xhr.lengthComputable) {
          this.loadingProgress = (xhr.loaded / xhr.total) * 100;
          this.cdr.detectChanges(); // Trigger Angular change detection
          console.log(`Loading: ${this.loadingProgress.toFixed(2)}%`);
        }
      },
      // onError callback
      (error) => {
        console.error('❌ Error loading GLTF:', error);
        this.isLoading = false;
        this.cdr.detectChanges();
      }
    );
  }

  private animate = (): void => {
    this.animationFrameId = requestAnimationFrame(this.animate);
    
    // Camera animations can be added here
    // Example: this.camera.position.x = Math.sin(Date.now() * 0.001) * 5;

    this.renderer.render(this.scene, this.camera);
  };

  // Public method to access camera for programmatic control
  public getCamera(): THREE.Camera | null {
    return this.camera || null;
  }

  // Public method to access scene for adding/removing objects
  public getScene(): THREE.Scene | null {
    return this.scene || null;
  }

  // Example: Animate camera to a position
  public animateCameraTo(position: THREE.Vector3, duration: number = 2000): void {
    if (!this.camera) return;
    
    // Simple animation example - you can use GSAP or other animation libraries
    const startPos = this.camera.position.clone();
    const startTime = Date.now();
    
    const animateStep = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      
      // Ease in-out
      const eased = progress < 0.5 
        ? 2 * progress * progress 
        : -1 + (4 - 2 * progress) * progress;
      
      this.camera.position.lerpVectors(startPos, position, eased);
      
      if (progress < 1) {
        requestAnimationFrame(animateStep);
      }
    };
    
    animateStep();
  }

  private onWindowResize = (): void => {
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
    }

    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}