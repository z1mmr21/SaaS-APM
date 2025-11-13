// ===============================================
//   ИСПРАВЛЕННАЯ ВЕРСИЯ GetPropertyTypeName
// ===============================================

// FFieldClass - это НЕ UObject! У него другая структура
// FFieldClass::Name находится по offset 0x00, а не 0x50
static std::string GetFieldClassName(uint64_t field_class_addr, const DumperConfig& cfg)
{
	if (!field_class_addr) return "Unknown";

	// FFieldClass имеет FName по offset 0x00 (не 0x50 как UObject!)
	return FNameToString(field_class_addr, cfg, field_class_addr + 0x00);
}

static std::string GetPropertyTypeName(uint64_t ffield_addr, const DumperConfig& cfg)
{
	if (!ffield_addr) return "Unknown";

	// Читаем ClassPrivate - это указатель на FFieldClass (не UObject!)
	const uint64_t cls_addr = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
	if (!cls_addr) return "Unknown";

	// Используем правильную функцию для получения имени FFieldClass
	std::string cls_name = GetFieldClassName(cls_addr, cfg);

	// Диагностика
	// printf("[DEBUG] Property at 0x%llX, ClassPrivate: 0x%llX, ClassName: %s\n",
	//        ffield_addr, cls_addr, cls_name.c_str());

	// ===============================================
	// ПРИМИТИВНЫЕ ТИПЫ
	// ===============================================
	if (cls_name == "BoolProperty") return "bool";
	if (cls_name == "Int8Property") return "int8";
	if (cls_name == "Int16Property") return "int16";
	if (cls_name == "IntProperty") return "int32";
	if (cls_name == "Int64Property") return "int64";
	if (cls_name == "UInt16Property") return "uint16";
	if (cls_name == "UInt32Property") return "uint32";
	if (cls_name == "UInt64Property") return "uint64";
	if (cls_name == "FloatProperty") return "float";
	if (cls_name == "DoubleProperty") return "double";
	if (cls_name == "NameProperty") return "FName";
	if (cls_name == "StrProperty") return "FString";
	if (cls_name == "TextProperty") return "FText";

	// ===============================================
	// BYTE PROPERTY (может быть uint8 или enum)
	// ===============================================
	if (cls_name == "ByteProperty")
	{
		// Проверяем, есть ли enum по offset 0x70
		uint64_t enum_addr = ReadU64(ffield_addr + 0x70);
		if (enum_addr)
		{
			std::string enum_name = GetObjectShortName(enum_addr, cfg);
			return "uint8"; // или можно "uint8 /* " + enum_name + " */"
		}
		return "uint8";
	}

	// ===============================================
	// ENUM PROPERTY
	// ===============================================
	if (cls_name == "EnumProperty")
	{
		// EnumProperty::Enum по offset 0x70
		uint64_t enum_addr = ReadU64(ffield_addr + 0x70);
		if (enum_addr)
		{
			std::string enum_name = GetObjectShortName(enum_addr, cfg);
			return enum_name; // Возвращаем имя enum
		}
		return "uint8";
	}

	// ===============================================
	// STRUCT PROPERTY
	// ===============================================
	if (cls_name == "StructProperty")
	{
		uint64_t struct_addr = ReadU64(ffield_addr + OFFSET_FSTRUCTPROPERTY_STRUCT);
		if (struct_addr)
		{
			std::string struct_name = GetObjectShortName(struct_addr, cfg);
			return struct_name; // Без префикса "struct", просто имя
		}
		return "UStruct";
	}

	// ===============================================
	// OBJECT PROPERTIES
	// ===============================================
	if (cls_name == "ObjectProperty" || cls_name == "ObjectPropertyBase")
	{
		// PropertyClass по offset 0x70
		uint64_t prop_class = ReadU64(ffield_addr + 0x70);
		if (prop_class)
		{
			std::string class_name = GetObjectShortName(prop_class, cfg);
			return class_name + "*"; // Указатель на класс
		}
		return "UObject*";
	}

	if (cls_name == "ObjectPtrProperty")
	{
		// PropertyClass по offset 0x70
		uint64_t prop_class = ReadU64(ffield_addr + 0x70);
		if (prop_class)
		{
			std::string class_name = GetObjectShortName(prop_class, cfg);
			return class_name + "*"; // В UE5 ObjectPtr часто используется как обычный указатель
		}
		return "UObject*";
	}

	if (cls_name == "WeakObjectProperty")
	{
		uint64_t prop_class = ReadU64(ffield_addr + 0x70);
		if (prop_class)
		{
			std::string class_name = GetObjectShortName(prop_class, cfg);
			return "TWeakObjectPtr<" + class_name + ">";
		}
		return "TWeakObjectPtr<UObject>";
	}

	if (cls_name == "LazyObjectProperty")
	{
		uint64_t prop_class = ReadU64(ffield_addr + 0x70);
		if (prop_class)
		{
			std::string class_name = GetObjectShortName(prop_class, cfg);
			return "TLazyObjectPtr<" + class_name + ">";
		}
		return "TLazyObjectPtr<UObject>";
	}

	if (cls_name == "SoftObjectProperty")
	{
		uint64_t prop_class = ReadU64(ffield_addr + 0x70);
		if (prop_class)
		{
			std::string class_name = GetObjectShortName(prop_class, cfg);
			return "TSoftObjectPtr<" + class_name + ">";
		}
		return "TSoftObjectPtr<UObject>";
	}

	if (cls_name == "ClassProperty")
	{
		// MetaClass по offset 0x78
		uint64_t meta_class = ReadU64(ffield_addr + 0x78);
		if (meta_class)
		{
			std::string class_name = GetObjectShortName(meta_class, cfg);
			return "TSubclassOf<" + class_name + ">";
		}
		return "UClass*";
	}

	if (cls_name == "SoftClassProperty")
	{
		uint64_t meta_class = ReadU64(ffield_addr + 0x78);
		if (meta_class)
		{
			std::string class_name = GetObjectShortName(meta_class, cfg);
			return "TSoftClassPtr<" + class_name + ">";
		}
		return "TSoftClassPtr<UObject>";
	}

	// ===============================================
	// INTERFACE PROPERTY
	// ===============================================
	if (cls_name == "InterfaceProperty")
	{
		uint64_t interface_class = ReadU64(ffield_addr + 0x70);
		if (interface_class)
		{
			std::string interface_name = GetObjectShortName(interface_class, cfg);
			return "TScriptInterface<" + interface_name + ">";
		}
		return "TScriptInterface<IInterface>";
	}

	// ===============================================
	// DELEGATE PROPERTIES
	// ===============================================
	if (cls_name == "DelegateProperty")
	{
		uint64_t signature = ReadU64(ffield_addr + 0x70);
		if (signature)
		{
			std::string sig_name = GetObjectShortName(signature, cfg);
			return "FScriptDelegate"; // или можно использовать sig_name
		}
		return "FScriptDelegate";
	}

	if (cls_name == "MulticastDelegateProperty" ||
		cls_name == "MulticastInlineDelegateProperty" ||
		cls_name == "MulticastSparseDelegateProperty")
	{
		uint64_t signature = ReadU64(ffield_addr + 0x70);
		if (signature)
		{
			std::string sig_name = GetObjectShortName(signature, cfg);
			// Можно возвращать sig_name или FMulticastScriptDelegate
			return "FMulticastScriptDelegate";
		}
		return "FMulticastScriptDelegate";
	}

	// ===============================================
	// ARRAY PROPERTY
	// ===============================================
	if (cls_name == "ArrayProperty")
	{
		// Inner property по offset 0x70
		uint64_t inner = ReadU64(ffield_addr + 0x70);
		if (inner)
		{
			std::string inner_type = GetPropertyTypeName(inner, cfg);
			return "TArray<" + inner_type + ">";
		}
		return "TArray<Unknown>";
	}

	// ===============================================
	// MAP PROPERTY
	// ===============================================
	if (cls_name == "MapProperty")
	{
		uint64_t key_prop = ReadU64(ffield_addr + 0x70);   // KeyProp
		uint64_t value_prop = ReadU64(ffield_addr + 0x78); // ValueProp

		std::string key_type = key_prop ? GetPropertyTypeName(key_prop, cfg) : "Unknown";
		std::string value_type = value_prop ? GetPropertyTypeName(value_prop, cfg) : "Unknown";

		return "TMap<" + key_type + ", " + value_type + ">";
	}

	// ===============================================
	// SET PROPERTY
	// ===============================================
	if (cls_name == "SetProperty")
	{
		uint64_t element_prop = ReadU64(ffield_addr + 0x70);
		if (element_prop)
		{
			std::string element_type = GetPropertyTypeName(element_prop, cfg);
			return "TSet<" + element_type + ">";
		}
		return "TSet<Unknown>";
	}

	// ===============================================
	// FIELD PATH PROPERTY
	// ===============================================
	if (cls_name == "FieldPathProperty")
	{
		return "TFieldPath";
	}

	// ===============================================
	// FALLBACK - неизвестный тип
	// ===============================================
	printf("[WARN] Unknown property type: %s at 0x%llX\n", cls_name.c_str(), ffield_addr);
	return cls_name;
}

// ===============================================
//   ДОПОЛНИТЕЛЬНАЯ ДИАГНОСТИЧЕСКАЯ ФУНКЦИЯ
// ===============================================
static void DiagnoseProperty(uint64_t ffield_addr, const DumperConfig& cfg)
{
	printf("\n========================================\n");
	printf("[*] Property Diagnosis at 0x%llX\n", ffield_addr);
	printf("========================================\n");

	uint64_t cls_addr = ReadU64(ffield_addr + OFFSET_FFIELD_CLASS_PRIVATE);
	printf("ClassPrivate (+0x48): 0x%llX\n", cls_addr);

	if (cls_addr)
	{
		// Пробуем оба способа чтения имени
		std::string name_method1 = GetFieldClassName(cls_addr, cfg);
		std::string name_method2 = GetObjectShortName(cls_addr, cfg);

		printf("  Method 1 (FFieldClass +0x00): %s\n", name_method1.c_str());
		printf("  Method 2 (UObject +0x50): %s\n", name_method2.c_str());
	}

	std::string prop_name = FNameToString(ffield_addr, cfg, ffield_addr + OFFSET_PROPRETY_FNAME);
	printf("Property Name (+0x60): %s\n", prop_name.c_str());

	uint32_t offset = ReadU32(ffield_addr + OFFSET_PROPERTY_OFFSET);
	uint32_t size = ReadU32(ffield_addr + OFFSET_PROPERTY_SIZE);
	printf("Offset (+0x84): 0x%X\n", offset);
	printf("Size (+0x74): 0x%X\n", size);

	// Для ArrayProperty, ObjectProperty и т.д. проверяем дополнительные поля
	uint64_t extra_70 = ReadU64(ffield_addr + 0x70);
	uint64_t extra_78 = ReadU64(ffield_addr + 0x78);
	uint64_t extra_b0 = ReadU64(ffield_addr + 0xB0);

	printf("\nExtra fields:\n");
	printf("  +0x70: 0x%llX\n", extra_70);
	printf("  +0x78: 0x%llX\n", extra_78);
	printf("  +0xB0: 0x%llX\n", extra_b0);

	if (extra_70)
	{
		std::string name_70 = GetObjectShortName(extra_70, cfg);
		printf("    -> Name at +0x70: %s\n", name_70.c_str());
	}

	printf("========================================\n\n");
}

// ===============================================
//   ПРИМЕР ИСПОЛЬЗОВАНИЯ
// ===============================================
/*
// В CollectClassProperties добавьте для отладки конкретного свойства:

if (p.name == "GroundFriction" || p.name == "IsServer" || p.name == "PlayerState")
{
    DiagnoseProperty(f, cfg);
}
*/
